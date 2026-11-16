import { Router } from 'express';
import { Role } from '@prisma/client';
import { create, get, list, remove, update } from '../controllers/entry.controller';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { idParams } from '../validators/common.validators';
import { createEntrySchema, listEntriesQuery, updateEntrySchema } from '../validators/entry.validators';

export const entryRouter = Router();

// Contributors manage only their own entries; every query is scoped to req.user.id.
entryRouter.use(requireAuth, requireRole(Role.CONTRIBUTOR));

entryRouter.get('/', validate({ query: listEntriesQuery }), list);
entryRouter.post('/', validate({ body: createEntrySchema }), create);
entryRouter.get('/:id', validate({ params: idParams }), get);
entryRouter.patch('/:id', validate({ params: idParams, body: updateEntrySchema }), update);
entryRouter.delete('/:id', validate({ params: idParams }), remove);
