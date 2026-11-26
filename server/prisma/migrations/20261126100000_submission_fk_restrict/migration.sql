-- DropForeignKey
ALTER TABLE "TimeEntry" DROP CONSTRAINT "TimeEntry_submissionId_fkey";

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "WeeklySubmission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
