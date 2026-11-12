-- One entry per user, task and day (one grid cell). Duplicates surface as 409 in the API.
CREATE UNIQUE INDEX "TimeEntry_userId_taskId_workDate_key" ON "TimeEntry"("userId", "taskId", "workDate");
