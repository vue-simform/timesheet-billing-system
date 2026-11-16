-- Hand-written: each submission status implies which fields are set, so the DB rejects impossible states
-- (e.g. APPROVED without a decider, REJECTED without a reason) even if the API is bypassed.
--   DRAFT     : nothing submitted or decided (a week moved back by an edit after submit)
--   SUBMITTED : submittedAt set, no decision yet
--   APPROVED  : submittedAt + decider + decidedAt, no reason
--   REJECTED  : submittedAt + decider + decidedAt + reason
ALTER TABLE "WeeklySubmission"
  ADD CONSTRAINT "WeeklySubmission_status_fields_check"
  CHECK (
    CASE "status"
      WHEN 'DRAFT' THEN "submittedAt" IS NULL AND "decidedById" IS NULL AND "decidedAt" IS NULL AND "reason" IS NULL
      WHEN 'SUBMITTED' THEN "submittedAt" IS NOT NULL AND "decidedById" IS NULL AND "decidedAt" IS NULL AND "reason" IS NULL
      WHEN 'APPROVED' THEN "submittedAt" IS NOT NULL AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL AND "reason" IS NULL
      WHEN 'REJECTED' THEN "submittedAt" IS NOT NULL AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL AND "reason" IS NOT NULL
    END
  );

ALTER TABLE "WeeklySubmission"
  ADD CONSTRAINT "WeeklySubmission_reason_length_check"
  CHECK ("reason" IS NULL OR char_length(btrim("reason")) BETWEEN 3 AND 500);
