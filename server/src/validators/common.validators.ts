import { z } from 'zod';
import { isLocalDateTime, isMonth, isRealDate, isValidTimeZone } from '../utils/time';

export const REASON_MIN = 3;
export const REASON_MAX = 500;

// Free-text reason for a reject or an unlock (same bounds as the DB CHECK constraints).
export const reasonText = z
  .string()
  .trim()
  .min(REASON_MIN, `Give a reason of at least ${REASON_MIN} characters`)
  .max(REASON_MAX, `Reason cannot exceed ${REASON_MAX} characters`);

export const month = z.string().refine(isMonth, 'Use YYYY-MM');

export const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(isRealDate, 'Not a real calendar date');

export const localDateTime = z.string().refine(isLocalDateTime, 'Use YYYY-MM-DDTHH:mm (no offset)');

export const timeZone = z.string().max(64).refine(isValidTimeZone, 'Unknown IANA timezone');

export const idParams = z.strictObject({ id: z.uuid() });
