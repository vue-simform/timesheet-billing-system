import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Single .env lives at the repo root; in Docker, values come from compose instead.
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  // Lifetime of both the JWT and the auth cookie that carries it.
  JWT_TTL_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(480),
  // Secure cookies need HTTPS; browsers also accept them on http://localhost. Set false only for non-localhost HTTP demos.
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Comma-separated browser origins allowed to call the API directly (dev: Vite on 5173).
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:8080')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  // Number of reverse proxies in front of the app (nginx = 1). Needed for correct client IPs in rate limiting.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  // Queries slower than this are logged as warnings.
  SLOW_QUERY_MS: z.coerce.number().int().positive().default(200),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export const usingPlaceholderSecret = env.JWT_SECRET.startsWith('change-me');
