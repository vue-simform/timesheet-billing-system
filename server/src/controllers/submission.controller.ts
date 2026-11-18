import type { Request, Response } from 'express';
import { authUser } from '../middleware/auth';
import * as submissionService from '../services/submission.service';
import type { ListSubmissionsQuery, RejectInput, SubmitWeekInput, WeekQuery } from '../validators/submission.validators';

export async function myWeek(req: Request, res: Response) {
  const { weekStart } = req.query as unknown as WeekQuery;
  const submission = await submissionService.getMyWeek(authUser(req), weekStart);
  res.json({ data: { submission } });
}

export async function submit(req: Request, res: Response) {
  const { weekStart } = req.body as SubmitWeekInput;
  const submission = await submissionService.submitWeek(authUser(req), weekStart);
  res.json({ data: { submission } });
}

export async function listTeam(req: Request, res: Response) {
  const submissions = await submissionService.listTeamSubmissions(authUser(req), req.query as unknown as ListSubmissionsQuery);
  res.json({ data: { submissions } });
}

export async function get(req: Request, res: Response) {
  const result = await submissionService.getSubmission(authUser(req), req.params.id as string);
  res.json({ data: result });
}

export async function approve(req: Request, res: Response) {
  const submission = await submissionService.approveSubmission(authUser(req), req.params.id as string);
  res.json({ data: { submission } });
}

export async function reject(req: Request, res: Response) {
  const { reason } = req.body as RejectInput;
  const submission = await submissionService.rejectSubmission(authUser(req), req.params.id as string, reason);
  res.json({ data: { submission } });
}
