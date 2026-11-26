-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'RELOCK';

-- AlterTable
ALTER TABLE "LockedPeriod" ADD COLUMN     "unlockReason" TEXT,
ADD COLUMN     "unlockedById" UUID;

-- CreateIndex
CREATE INDEX "LockedPeriod_unlockedById_idx" ON "LockedPeriod"("unlockedById");

-- CreateIndex
CREATE INDEX "TimeEntry_workDate_idx" ON "TimeEntry"("workDate");

-- AddForeignKey
ALTER TABLE "LockedPeriod" ADD CONSTRAINT "LockedPeriod_unlockedById_fkey" FOREIGN KEY ("unlockedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
