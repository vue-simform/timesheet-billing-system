import type { Request, Response } from 'express';
import { authUser } from '../middleware/auth';
import * as lockService from '../services/lock.service';
import type { ListLocksQuery, LockMonthInput, MonthQuery, UnlockInput } from '../validators/lock.validators';

export async function list(req: Request, res: Response) {
  const { year } = req.query as unknown as ListLocksQuery;
  const locks = await lockService.listLocks(year);
  res.json({ data: { locks } });
}

export async function pending(req: Request, res: Response) {
  const { month } = req.query as unknown as MonthQuery;
  res.json({ data: await lockService.pendingWeeks(month) });
}

export async function lock(req: Request, res: Response) {
  const { month } = req.body as LockMonthInput;
  const result = await lockService.lockMonth(authUser(req), month);
  res.status(201).json({ data: result });
}

export async function unlock(req: Request, res: Response) {
  const { reason } = req.body as UnlockInput;
  const lockRow = await lockService.unlockPeriod(authUser(req), req.params.id as string, reason);
  res.json({ data: { lock: lockRow } });
}
