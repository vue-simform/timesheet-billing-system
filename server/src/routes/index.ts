import { Router } from 'express';
import { healthRouter } from './health.routes';
import { authRouter } from './auth.routes';
import { projectRouter } from './project.routes';
import { entryRouter } from './entry.routes';
import { submissionRouter } from './submission.routes';
import { lockRouter } from './lock.routes';
import { reportRouter } from './report.routes';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/projects', projectRouter);
apiRouter.use('/entries', entryRouter);
apiRouter.use('/submissions', submissionRouter);
apiRouter.use('/locks', lockRouter);
apiRouter.use('/reports', reportRouter);
