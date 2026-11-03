// Runs before every test file, before src/config/env.ts is imported.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET ??= 'test-secret-that-is-at-least-32-characters-long';
process.env.CORS_ORIGINS = 'http://localhost:5173';
