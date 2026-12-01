import { z } from 'zod';
import { month } from './common.validators';

export const MAX_REPORT_MONTHS = 36;

export const ROLLUP_DIMENSIONS = ['person', 'project', 'month'] as const;
export type RollupDimension = (typeof ROLLUP_DIMENSIONS)[number];

const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;

/**
 * groupBy is a comma-separated list of whitelisted dimensions, e.g. "project" or "project,month".
 * Order is kept (it is the sort order of the result); duplicates are rejected.
 */
const groupBy = z
  .string()
  .max(40)
  .transform((s) => s.split(',').map((part) => part.trim()))
  .pipe(
    z
      .array(z.enum(ROLLUP_DIMENSIONS, { message: `Use one or more of: ${ROLLUP_DIMENSIONS.join(', ')}` }))
      .min(1)
      .max(ROLLUP_DIMENSIONS.length)
      .refine((dims) => new Set(dims).size === dims.length, 'Each dimension can appear only once'),
  );

export const rollupQuery = z
  .strictObject({ groupBy, from: month, to: month })
  .refine((q) => q.from <= q.to, { path: ['to'], message: '"to" must be on or after "from"' })
  .refine((q) => monthIndex(q.to) - monthIndex(q.from) < MAX_REPORT_MONTHS, {
    path: ['to'],
    message: `Range cannot exceed ${MAX_REPORT_MONTHS} months`,
  });

// asOf: count hours up to the end of that month (budget burn "as of"). Omitted: all hours ever logged.
export const budgetQuery = z.strictObject({ asOf: month.optional() });

export type RollupQuery = z.infer<typeof rollupQuery>;
export type BudgetQuery = z.infer<typeof budgetQuery>;
