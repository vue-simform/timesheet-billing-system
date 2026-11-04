-- Hand-written: invariants Prisma can't express. The DB rejects bad data even if the API is bypassed.

-- Hours: (0, 24] in 0.25 steps
ALTER TABLE "TimeEntry"
  ADD CONSTRAINT "TimeEntry_hours_check"
  CHECK ("hours" > 0 AND "hours" <= 24 AND ("hours" * 4) = floor("hours" * 4));

ALTER TABLE "Project"
  ADD CONSTRAINT "Project_budgetHours_check" CHECK ("budgetHours" >= 0);

-- Weeks run Monday to Sunday
ALTER TABLE "WeeklySubmission"
  ADD CONSTRAINT "WeeklySubmission_weekStart_monday_check" CHECK (EXTRACT(ISODOW FROM "weekStart") = 1);

-- Locks cover exactly one calendar month
ALTER TABLE "LockedPeriod"
  ADD CONSTRAINT "LockedPeriod_month_check"
  CHECK (
    "periodStart" = date_trunc('month', "periodStart")::date
    AND "periodEnd" = (date_trunc('month', "periodStart") + interval '1 month - 1 day')::date
  );

-- Emails are stored normalised so the unique index is effectively case-insensitive
ALTER TABLE "User"
  ADD CONSTRAINT "User_email_lowercase_check" CHECK ("email" = lower("email"));

ALTER TABLE "User"
  ADD CONSTRAINT "User_not_own_manager_check" CHECK ("managerId" IS NULL OR "managerId" <> "id");

-- Audit log is append-only: evidence for invoice disputes must not be editable.
CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_APPEND_ONLY: audit log rows cannot be %', lower(TG_OP) USING ERRCODE = 'P0001';
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
