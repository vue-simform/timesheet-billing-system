import { Router } from 'express';
import { Role } from '@prisma/client';
import { budget, rollup } from '../controllers/report.controller';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { budgetQuery, rollupQuery } from '../validators/report.validators';

export const reportRouter = Router();

// Managers (their own projects only, scoped in the service) and finance (all projects). Contributors get 403.
reportRouter.use(requireAuth, requireRole(Role.MANAGER, Role.FINANCE));

reportRouter.get('/rollup', validate({ query: rollupQuery }), rollup);
reportRouter.get('/budget', validate({ query: budgetQuery }), budget);
