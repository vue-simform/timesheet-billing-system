import { Router } from 'express';
import { healthRouter } from './health.routes';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
// Phase 1+: auth, projects, entries, submissions, locks, reports, audit
