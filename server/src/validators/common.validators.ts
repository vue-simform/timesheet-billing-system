import { z } from 'zod';
import { isLocalDateTime, isRealDate, isValidTimeZone } from '../utils/time';

export const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(isRealDate, 'Not a real calendar date');

export const localDateTime = z.string().refine(isLocalDateTime, 'Use YYYY-MM-DDTHH:mm (no offset)');

export const timeZone = z.string().max(64).refine(isValidTimeZone, 'Unknown IANA timezone');

export const idParams = z.strictObject({ id: z.uuid() });
