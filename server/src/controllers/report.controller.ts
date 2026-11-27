import type { Request, Response } from 'express';
import { authUser } from '../middleware/auth';
import * as reportService from '../services/report.service';
import type { BudgetQuery, RollupQuery } from '../validators/report.validators';

export async function rollup(req: Request, res: Response) {
  const query = req.query as unknown as RollupQuery;
  res.json({ data: await reportService.rollup(authUser(req), query) });
}

export async function budget(req: Request, res: Response) {
  const query = req.query as unknown as BudgetQuery;
  res.json({ data: await reportService.budget(authUser(req), query) });
}
