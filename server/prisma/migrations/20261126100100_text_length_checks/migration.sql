-- Hand-written: bound free-text columns in the DB too, not only in Zod (reason/unlockReason are already bounded).

-- Same limit as entry.validators.ts (note max 500)
ALTER TABLE "TimeEntry"
  ADD CONSTRAINT "TimeEntry_note_length_check" CHECK ("note" IS NULL OR char_length("note") <= 500);

-- Names are only written by the seed today; keep them sane and non-blank anyway.
ALTER TABLE "User"
  ADD CONSTRAINT "User_name_length_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 200);

ALTER TABLE "Project"
  ADD CONSTRAINT "Project_name_length_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 200);

ALTER TABLE "Task"
  ADD CONSTRAINT "Task_name_length_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 200);
