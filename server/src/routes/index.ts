import { Router } from 'express';
import { healthRouter } from './health.routes';
import { authRouter } from './auth.routes';
import { projectRouter } from './project.routes';
import { entryRouter } from './entry.routes';
import { submissionRouter } from './submission.routes';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/projects', projectRouter);
apiRouter.use('/entries', entryRouter);
apiRouter.use('/submissions', submissionRouter);
// Phase 4+: locks, reports
