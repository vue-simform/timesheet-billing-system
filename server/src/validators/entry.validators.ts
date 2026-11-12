import { z } from 'zod';
import { daysBetween } from '../utils/time';
import { dateOnly, localDateTime, timeZone } from './common.validators';

export const MAX_RANGE_DAYS = 93;

const hours = z.number().gt(0, 'Hours must be more than 0').max(24, 'Hours cannot exceed 24').multipleOf(0.25, 'Use 0.25 h steps');
const note = z.string().trim().max(500).nullable();

// The date comes either as the project-timezone date (grid) or as a wall-clock start + the client's timezone.
const when = {
  workDate: dateOnly.optional(),
  startedAt: localDateTime.optional(),
  timezone: timeZone.optional(),
};

type WhenInput = { workDate?: string; startedAt?: string; timezone?: string };

function checkWhen(value: WhenInput, ctx: z.RefinementCtx, required: boolean) {
  const hasDate = value.workDate !== undefined;
  const hasStart = value.startedAt !== undefined || value.timezone !== undefined;
  if (hasDate && hasStart) {
    ctx.addIssue({ code: 'custom', path: ['workDate'], message: 'Send either workDate or startedAt + timezone, not both' });
  } else if (hasStart && (value.startedAt === undefined || value.timezone === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['startedAt'], message: 'startedAt and timezone must be sent together' });
  } else if (required && !hasDate && !hasStart) {
    ctx.addIssue({ code: 'custom', path: ['workDate'], message: 'workDate (or startedAt + timezone) is required' });
  }
}

export const createEntrySchema = z
  .strictObject({
    projectId: z.uuid(),
    taskId: z.uuid(),
    hours,
    billable: z.boolean(),
    note: note.optional(),
    ...when,
  })
  .superRefine((v, ctx) => checkWhen(v, ctx, true));

export const updateEntrySchema = z
  .strictObject({
    projectId: z.uuid().optional(),
    taskId: z.uuid().optional(),
    hours: hours.optional(),
    billable: z.boolean().optional(),
    note: note.optional(),
    ...when,
  })
  .superRefine((v, ctx) => {
    if (Object.keys(v).length === 0) ctx.addIssue({ code: 'custom', message: 'Nothing to update' });
    if (v.projectId !== undefined && v.taskId === undefined) {
      ctx.addIssue({ code: 'custom', path: ['taskId'], message: 'taskId is required when changing project' });
    }
    checkWhen(v, ctx, false);
  });

export const listEntriesQuery = z
  .strictObject({ from: dateOnly, to: dateOnly })
  .refine((q) => q.from <= q.to, { path: ['to'], message: '"to" must be on or after "from"' })
  .refine((q) => daysBetween(q.from, q.to) < MAX_RANGE_DAYS, {
    path: ['to'],
    message: `Range cannot exceed ${MAX_RANGE_DAYS} days`,
  });

export type CreateEntryInput = z.infer<typeof createEntrySchema>;
export type UpdateEntryInput = z.infer<typeof updateEntrySchema>;
export type ListEntriesQuery = z.infer<typeof listEntriesQuery>;
