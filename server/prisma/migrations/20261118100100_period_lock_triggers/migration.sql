-- Hand-written: the period lock lives in the database, so it holds even when the API is bypassed.
-- See README "Design decisions" (lock scope, one active lock per month, lock vs in-flight edit).
--
-- Custom SQLSTATEs (class "PL" is not used by Postgres):
--   PL423  PERIOD_LOCKED          a TimeEntry write touches a locked month         -> API 423
--   PL409  PERIOD_ALREADY_LOCKED  a second active lock for the same month          -> API 409
--   PL400  LOCK_HISTORY_IMMUTABLE a lock row was deleted, edited, or unlocked twice

-- Unlock fields are all set or all null, and an unlock reason is 3-500 chars (same rule as reject reasons).
ALTER TABLE "LockedPeriod"
  ADD CONSTRAINT "LockedPeriod_unlock_fields_check"
  CHECK (
    ("unlockedAt" IS NULL AND "unlockedById" IS NULL AND "unlockReason" IS NULL)
    OR (
      "unlockedAt" IS NOT NULL AND "unlockedById" IS NOT NULL AND "unlockReason" IS NOT NULL
      AND char_length(btrim("unlockReason")) BETWEEN 3 AND 500
      AND "unlockedAt" >= "lockedAt"
    )
  );

-- Advisory-lock key for a month: (namespace, months since year 0). The namespace keeps it apart from the
-- per-user day/week locks in services/advisoryLocks.ts. The lock routine takes it EXCLUSIVE, every entry
-- write takes it SHARED, so a lock waits for in-flight writes and any later write sees the lock.
CREATE OR REPLACE FUNCTION period_lock_key(month_start date) RETURNS integer AS $$
  SELECT (EXTRACT(YEAR FROM month_start)::integer * 12 + EXTRACT(MONTH FROM month_start)::integer - 1);
$$ LANGUAGE sql IMMUTABLE;

-- workDate is already the project-local date, so the month is date_trunc on the date itself (no tz math).
-- The ::timestamp cast avoids date_trunc's timestamptz overload, which would depend on the session TimeZone.
CREATE OR REPLACE FUNCTION enforce_period_lock() RETURNS trigger AS $$
DECLARE
  months date[] := '{}';
  m date;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    months := months || date_trunc('month', OLD."workDate"::timestamp)::date;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    months := months || date_trunc('month', NEW."workDate"::timestamp)::date;
  END IF;

  -- Distinct and sorted, so concurrent writes always take the month locks in the same order.
  FOR m IN SELECT DISTINCT x FROM unnest(months) AS x ORDER BY x LOOP
    PERFORM pg_advisory_xact_lock_shared(hashtext('period_lock'), period_lock_key(m));
    -- This function is VOLATILE, so this query sees locks committed while we waited above.
    IF EXISTS (SELECT 1 FROM "LockedPeriod" WHERE "periodStart" = m AND "unlockedAt" IS NULL) THEN
      RAISE EXCEPTION 'PERIOD_LOCKED: % is locked', to_char(m, 'YYYY-MM') USING ERRCODE = 'PL423';
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_period_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "TimeEntry"
  FOR EACH ROW EXECUTE FUNCTION enforce_period_lock();

-- Lock rows are history: never deleted, never edited, unlocked at most once. Relocking inserts a new row.
-- INSERT also enforces one active lock per month (a trigger rather than a partial unique index, which
-- Prisma 6 would drop). The exclusive month lock serialises concurrent lock/unlock/relock of one month
-- and makes a new lock wait for in-flight entry writes.
CREATE OR REPLACE FUNCTION locked_period_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LOCK_HISTORY_IMMUTABLE: locked periods cannot be deleted; unlock instead' USING ERRCODE = 'PL400';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."unlockedAt" IS NOT NULL
       OR NEW."unlockedAt" IS NULL
       OR NEW.id <> OLD.id
       OR NEW."periodStart" <> OLD."periodStart"
       OR NEW."periodEnd" <> OLD."periodEnd"
       OR NEW."lockedById" <> OLD."lockedById"
       OR NEW."lockedAt" <> OLD."lockedAt" THEN
      RAISE EXCEPTION 'LOCK_HISTORY_IMMUTABLE: a lock can only be unlocked, once' USING ERRCODE = 'PL400';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('period_lock'), period_lock_key(OLD."periodStart"));
    RETURN NEW;
  END IF;

  -- INSERT
  PERFORM pg_advisory_xact_lock(hashtext('period_lock'), period_lock_key(NEW."periodStart"));
  IF NEW."unlockedAt" IS NULL AND EXISTS (
    SELECT 1 FROM "LockedPeriod" WHERE "periodStart" = NEW."periodStart" AND "unlockedAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'PERIOD_ALREADY_LOCKED: % is already locked', to_char(NEW."periodStart", 'YYYY-MM')
      USING ERRCODE = 'PL409';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER locked_period_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "LockedPeriod"
  FOR EACH ROW EXECUTE FUNCTION locked_period_guard();
