import { Router } from 'express';
import { Role } from '@prisma/client';
import { approve, get, listTeam, myWeek, reject, submit } from '../controllers/submission.controller';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { idParams } from '../validators/common.validators';
import { listSubmissionsQuery, rejectSchema, submitWeekSchema, weekQuery } from '../validators/submission.validators';

export const submissionRouter = Router();

submissionRouter.use(requireAuth);

// Contributor: my week's status, and submitting it. Always scoped to req.user.id.
submissionRouter.get('/week', requireRole(Role.CONTRIBUTOR), validate({ query: weekQuery }), myWeek);
submissionRouter.post('/', requireRole(Role.CONTRIBUTOR), validate({ body: submitWeekSchema }), submit);

// Manager: direct reports' weeks, and decisions on them (managerId checked in the service, 403 otherwise).
submissionRouter.get('/', requireRole(Role.MANAGER), validate({ query: listSubmissionsQuery }), listTeam);
submissionRouter.post('/:id/approve', requireRole(Role.MANAGER), validate({ params: idParams }), approve);
submissionRouter.post('/:id/reject', requireRole(Role.MANAGER), validate({ params: idParams, body: rejectSchema }), reject);

// Owner or owner's manager; anyone else gets 404.
submissionRouter.get('/:id', requireRole(Role.CONTRIBUTOR, Role.MANAGER), validate({ params: idParams }), get);
