import { z } from 'zod';
import dotenv from 'dotenv';

// Load environment variables from .env file
// Skip dotenv in test mode when VITEST is set (tests set env vars directly)
if (!process.env.VITEST) {
  dotenv.config();
}

// First check if mock mode is enabled
const useMockServices = process.env.USE_MOCK_SERVICES === 'true';

// Schema that makes external services optional in mock mode
const envSchema = z.object({
  // Environment
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().transform(Number).default('3000'),

  // Mock mode flag
  USE_MOCK_SERVICES: z.string().transform(val => val === 'true').default('false'),

  // Database (optional in mock mode)
  DATABASE_URL: useMockServices ? z.string().url().default('postgresql://test:test@localhost:5432/test') : z.string().url(),
  SUPABASE_URL: useMockServices ? z.string().url().default('http://localhost:54321') : z.string().url(),
  SUPABASE_ANON_KEY: useMockServices ? z.string().min(1).default('test-anon-key') : z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: useMockServices ? z.string().min(1).default('test-service-role-key') : z.string().min(1),

  // Redis (optional in mock mode)
  REDIS_URL: useMockServices ? z.string().url().default('redis://localhost:6379') : z.string().url(),
  REDIS_PASSWORD: z.string().optional(),

  // Lemon Squeezy (optional in mock mode)
  LS_API_KEY: useMockServices ? z.string().min(1).default('test-ls-api-key') : z.string().min(1),
  LS_WEBHOOK_SECRET: useMockServices ? z.string().min(1).default('test-webhook-secret') : z.string().min(1),
  LS_STORE_ID: useMockServices ? z.string().min(1).default('12345') : z.string().min(1),
  LS_API_URL: z.string().url().default('https://api.lemonsqueezy.com/v1'),

  // Email (optional in mock mode)
  RESEND_API_KEY: useMockServices ? z.string().min(1).default('re_test') : z.string().min(1),
  DEFAULT_FROM_EMAIL: useMockServices ? z.string().email().default('test@test.com') : z.string().email(),

  // Security
  ADMIN_API_KEY: useMockServices ? z.string().min(1).default('test-admin-api-key') : z.string().min(1),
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

/**
 * Cache for validated environment to avoid re-parsing on every access
 * This allows tests to set environment variables before importing modules
 */
let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = validateEnv();
  }
  return cachedEnv;
}

/**
 * Reset cached environment (for testing purposes)
 * This allows tests to change environment variables and re-validate
 */
export function resetEnvCache(): void {
  cachedEnv = null;
}

// Legacy export for backward compatibility
export const env = getEnv();

/**
 * Check if mock services are enabled
 */
export function isMockMode(): boolean {
  return getEnv().USE_MOCK_SERVICES;
}
