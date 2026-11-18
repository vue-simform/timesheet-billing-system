import { Router } from 'express';
import { Role } from '@prisma/client';
import { list, lock, pending, unlock } from '../controllers/lock.controller';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { idParams } from '../validators/common.validators';
import { listLocksQuery, lockMonthSchema, monthQuery, unlockSchema } from '../validators/lock.validators';

export const lockRouter = Router();

// Finance only. Contributors learn which months are locked from GET /api/entries (lockedMonths).
lockRouter.use(requireAuth, requireRole(Role.FINANCE));

lockRouter.get('/', validate({ query: listLocksQuery }), list);
lockRouter.get('/pending', validate({ query: monthQuery }), pending);
lockRouter.post('/', validate({ body: lockMonthSchema }), lock);
lockRouter.post('/:id/unlock', validate({ params: idParams, body: unlockSchema }), unlock);
