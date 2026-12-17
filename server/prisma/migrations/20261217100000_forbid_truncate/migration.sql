-- Hand-written: TRUNCATE does not fire row-level triggers, so on its own it would get past enforce_period_lock
-- (TimeEntry), locked_period_guard (LockedPeriod: wiping it would unlock every month) and the append-only guard
-- (AuditLog). Nothing in the app truncates these tables, so it is always refused, locked month or not.
-- TRUNCATE ... CASCADE from a parent table (User, Project, Task, WeeklySubmission) fires these triggers too.
--
-- Custom SQLSTATE: PL405 TRUNCATE_FORBIDDEN
CREATE OR REPLACE FUNCTION forbid_truncate() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE_FORBIDDEN: % cannot be truncated', TG_TABLE_NAME USING ERRCODE = 'PL405';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER time_entry_no_truncate
  BEFORE TRUNCATE ON "TimeEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();

CREATE TRIGGER locked_period_no_truncate
  BEFORE TRUNCATE ON "LockedPeriod"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();

CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();
