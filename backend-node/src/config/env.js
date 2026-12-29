import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  FRONTEND_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  MONGO_URI: z.string().min(1),
  REDIS_MODE: z.enum(['redis', 'memory']).default('redis'),
  REDIS_URL: z.string().optional().default(''),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  JAVA_DOC_ENGINE_URL: z.string().url().default('http://127.0.0.1:8081'),
  INTERNAL_SERVICE_TOKEN: z.string().min(16, 'INTERNAL_SERVICE_TOKEN must be at least 16 characters'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  LOCAL_STORAGE_DIR: z.string().default('../storage/local'),
  MAX_PDF_BYTES: z.coerce.number().int().positive().default(20 * 1024 * 1024),
  MAX_BRIEF_PACK_ITEMS: z.coerce.number().int().min(1).max(25).default(25),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(16).default('dev-only-razorpay-webhook-secret-change-me'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('noreply@casevault.local'),
  ENABLE_CRON_JOBS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export function loadEnv(overrides = {}) {
  const parsed = envSchema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const cfg = parsed.data;

  // Fail closed in production: never silently downgrade Redis to in-memory
  if (cfg.NODE_ENV === 'production' && cfg.REDIS_MODE === 'memory') {
    throw new Error('REDIS_MODE=memory is forbidden in production. Configure REDIS_URL.');
  }
  if (cfg.REDIS_MODE === 'redis' && !cfg.REDIS_URL) {
    throw new Error('REDIS_URL is required when REDIS_MODE=redis.');
  }

  return {
    ...cfg,
    COOKIE_SECURE: cfg.COOKIE_SECURE ?? cfg.NODE_ENV === 'production',
    LOCAL_STORAGE_DIR: path.resolve(process.cwd(), cfg.LOCAL_STORAGE_DIR),
    ALLOWED_ORIGINS: cfg.FRONTEND_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
  };
}

export const env = loadEnv();
