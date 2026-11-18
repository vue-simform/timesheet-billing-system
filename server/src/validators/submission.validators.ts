import { z } from 'zod';
import { weekBounds } from '../utils/time';
import { dateOnly, reasonText } from './common.validators';

export const LIST_LIMIT_DEFAULT = 50;
export const LIST_LIMIT_MAX = 100;

// Weeks run Monday to Sunday; a weekStart that isn't a Monday is a client bug, not something to round.
const monday = dateOnly.refine((d) => weekBounds(d).weekStart === d, 'weekStart must be a Monday');

export const submitWeekSchema = z.strictObject({ weekStart: monday });

export const weekQuery = z.strictObject({ weekStart: monday });

export const rejectSchema = z.strictObject({ reason: reasonText });

// Manager's team list. DRAFT isn't listable: managers only see weeks that were handed in.
export const listSubmissionsQuery = z.strictObject({
  status: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED']).default('SUBMITTED'),
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT),
});

export type SubmitWeekInput = z.infer<typeof submitWeekSchema>;
export type WeekQuery = z.infer<typeof weekQuery>;
export type RejectInput = z.infer<typeof rejectSchema>;
export type ListSubmissionsQuery = z.infer<typeof listSubmissionsQuery>;
