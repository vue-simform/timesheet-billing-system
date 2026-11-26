import { z } from 'zod';
import { month, reasonText } from './common.validators';

export const listLocksQuery = z.strictObject({
  year: z.coerce.number().int().min(2000).max(2100),
});

export const monthQuery = z.strictObject({ month });

export const lockMonthSchema = z.strictObject({ month });

export const unlockSchema = z.strictObject({ reason: reasonText });

export type ListLocksQuery = z.infer<typeof listLocksQuery>;
export type MonthQuery = z.infer<typeof monthQuery>;
export type LockMonthInput = z.infer<typeof lockMonthSchema>;
export type UnlockInput = z.infer<typeof unlockSchema>;
