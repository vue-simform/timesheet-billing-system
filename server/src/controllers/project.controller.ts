import type { Request, Response } from 'express';
import { authUser } from '../middleware/auth';
import * as projectService from '../services/project.service';

export async function list(req: Request, res: Response) {
  const projects = await projectService.listProjects(authUser(req));
  res.json({ data: { projects } });
}
