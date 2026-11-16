import { z } from 'zod';

export const loginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  // Upper bound stops very long inputs from wasting CPU in bcrypt.
  password: z.string().min(1).max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;
