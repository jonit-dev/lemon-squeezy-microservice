import { z } from 'zod';

const envSchema = z.object({
  // Environment
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().transform(Number).default('3000'),

  // Database
  DATABASE_URL: z.string().url(),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  // Redis
  REDIS_URL: z.string().url(),
  REDIS_PASSWORD: z.string().optional(),

  // Lemon Squeezy
  LS_API_KEY: z.string().min(1),
  LS_WEBHOOK_SECRET: z.string().min(1),
  LS_STORE_ID: z.string().min(1),
  LS_API_URL: z.string().url().default('https://api.lemonsqueezy.com/v1'),

  // Email (Resend)
  RESEND_API_KEY: z.string().min(1),
  DEFAULT_FROM_EMAIL: z.string().email(),

  // Security
  ADMIN_API_KEY: z.string().min(1),
  API_KEY_HEADER: z.string().default('x-api-key'),

  // Logging
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  LOG_FORMAT: z.enum(['json', 'pretty']).default('pretty'),

  // Rate Limiting
  RATE_LIMIT_TTL: z.string().transform(Number).default('60'),
  RATE_LIMIT_MAX: z.string().transform(Number).default('100'),

  // CORS
  CORS_ORIGIN: z.string().default('*'),
  CORS_CREDENTIALS: z.string().transform(val => val === 'true').default('true'),

  // BullMQ
  JOB_CONCURRENCY: z.string().transform(Number).default('10'),
  JOB_RETRY_ATTEMPTS: z.string().transform(Number).default('3'),
  JOB_RETRY_DELAY: z.string().transform(Number).default('5000'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const errors = parsed.error.errors.map(err => ({
      path: err.path.join('.'),
      message: err.message,
    }));

    console.error('❌ Invalid environment variables:');
    errors.forEach(err => {
      console.error(`  - ${err.path}: ${err.message}`);
    });

    throw new Error('Environment validation failed');
  }

  return parsed.data;
}

export const env = validateEnv();
