import type { Request, Response } from 'express';
import { authUser } from '../middleware/auth';
import * as entryService from '../services/entry.service';
import type { CreateEntryInput, ListEntriesQuery, UpdateEntryInput } from '../validators/entry.validators';

export async function list(req: Request, res: Response) {
  const entries = await entryService.listEntries(authUser(req), req.query as unknown as ListEntriesQuery);
  res.json({ data: { entries } });
}

export async function get(req: Request, res: Response) {
  const entry = await entryService.getEntry(authUser(req), req.params.id as string);
  res.json({ data: { entry } });
}

export async function create(req: Request, res: Response) {
  const result = await entryService.createEntry(authUser(req), req.body as CreateEntryInput);
  res.status(201).json({ data: result });
}

export async function update(req: Request, res: Response) {
  const result = await entryService.updateEntry(authUser(req), req.params.id as string, req.body as UpdateEntryInput);
  res.json({ data: result });
}

export async function remove(req: Request, res: Response) {
  await entryService.deleteEntry(authUser(req), req.params.id as string);
  res.status(204).end();
}
