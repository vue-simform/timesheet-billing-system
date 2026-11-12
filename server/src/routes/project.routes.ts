import { Router } from 'express';
import { list } from '../controllers/project.controller';
import { requireAuth } from '../middleware/auth';

export const projectRouter = Router();

projectRouter.get('/', requireAuth, list);
