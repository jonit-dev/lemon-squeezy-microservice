/**
 * Environment Variable Validation Tests
 * Tests for Zod environment validation in src/config/env.ts
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock dotenv to prevent it from loading .env file during tests
vi.mock('dotenv', () => ({
  default: {
    config: vi.fn(() => ({})),
  },
  config: vi.fn(() => ({})),
}));

describe('Environment Validation', () => {
  const originalEnv = process.env;
  const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

  beforeEach(() => {
    // Reset modules to ensure fresh env validation
    vi.resetModules();
    // Re-apply dotenv mock after reset
    vi.doMock('dotenv', () => ({
      default: {
        config: vi.fn(() => ({})),
      },
      config: vi.fn(() => ({})),
    }));
    // Start with a clean slate
    process.env = {};
    consoleErrorSpy.mockClear();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  afterAll(() => {
    consoleErrorSpy.mockRestore();
  });

  describe('Required Environment Variables', () => {
    it('should throw on missing DATABASE_URL', async () => {
      // Set all required vars except DATABASE_URL
      // USE_MOCK_SERVICES: 'false' ensures we test real validation
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'false',
        // DATABASE_URL: missing
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        REDIS_URL: 'redis://localhost:6379',
        LS_API_KEY: 'test-key',
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test',
        DEFAULT_FROM_EMAIL: 'test@example.com',
        ADMIN_API_KEY: 'test-admin',
      };

      await expect(async () => {
        const { validateEnv } = await import('../config/env.js');
        validateEnv();
      }).rejects.toThrow();
    });

    it('should throw on missing LS_API_KEY', async () => {
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'false',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        REDIS_URL: 'redis://localhost:6379',
        // LS_API_KEY: missing
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test',
        DEFAULT_FROM_EMAIL: 'test@example.com',
        ADMIN_API_KEY: 'test-admin',
      };

      await expect(async () => {
        const { validateEnv } = await import('../config/env.js');
        validateEnv();
      }).rejects.toThrow();
    });

    it('should throw on missing REDIS_URL', async () => {
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'false',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        // REDIS_URL: missing
        LS_API_KEY: 'test-key',
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test',
        DEFAULT_FROM_EMAIL: 'test@example.com',
        ADMIN_API_KEY: 'test-admin',
      };

      await expect(async () => {
        const { validateEnv } = await import('../config/env.js');
        validateEnv();
      }).rejects.toThrow();
    });

    it('should throw on missing RESEND_API_KEY', async () => {
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'false',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        REDIS_URL: 'redis://localhost:6379',
        LS_API_KEY: 'test-key',
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        // RESEND_API_KEY: missing
        DEFAULT_FROM_EMAIL: 'test@example.com',
        ADMIN_API_KEY: 'test-admin',
      };

      await expect(async () => {
        const { validateEnv } = await import('../config/env.js');
        validateEnv();
      }).rejects.toThrow();
    });
  });

  describe('Valid Environment Configuration', () => {
    it('should pass with all required variables', async () => {
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'false',
        PORT: '3000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-anon-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
        REDIS_URL: 'redis://localhost:6379',
        LS_API_KEY: 'test-ls-api-key',
        LS_WEBHOOK_SECRET: 'test-webhook-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test_api_key',
        DEFAULT_FROM_EMAIL: 'test@example.com',
        ADMIN_API_KEY: 'test-admin-api-key',
      };

      const { validateEnv } = await import('../config/env.js');
      const env = validateEnv();

      expect(env.NODE_ENV).toBe('test');
      expect(env.PORT).toBe(3000);
      expect(env.LS_STORE_ID).toBe('12345');
    });
  });

  describe('Default Values', () => {
    it('should use default PORT if not specified', async () => {
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'false',
        // PORT not specified - should default to 3000
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        REDIS_URL: 'redis://localhost:6379',
        LS_API_KEY: 'test-key',
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test',
        DEFAULT_FROM_EMAIL: 'test@example.com',
        ADMIN_API_KEY: 'test-admin',
      };

      const { validateEnv } = await import('../config/env.js');
      const env = validateEnv();

      expect(env.PORT).toBe(3000);
    });

    it('should use default LOG_LEVEL if not specified', async () => {
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'false',
        // LOG_LEVEL not specified - should default to 'info'
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        REDIS_URL: 'redis://localhost:6379',
        LS_API_KEY: 'test-key',
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test',
        DEFAULT_FROM_EMAIL: 'test@example.com',
        ADMIN_API_KEY: 'test-admin',
      };

      const { validateEnv } = await import('../config/env.js');
      const env = validateEnv();

      expect(env.LOG_LEVEL).toBe('info');
    });
  });

  describe('Invalid Values', () => {
    it('should throw on invalid NODE_ENV', async () => {
      process.env = {
        NODE_ENV: 'invalid_env',
        USE_MOCK_SERVICES: 'false',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        REDIS_URL: 'redis://localhost:6379',
        LS_API_KEY: 'test-key',
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test',
        DEFAULT_FROM_EMAIL: 'test@example.com',
        ADMIN_API_KEY: 'test-admin',
      };

      await expect(async () => {
        const { validateEnv } = await import('../config/env.js');
        validateEnv();
      }).rejects.toThrow();
    });

    it('should throw on invalid email format', async () => {
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'false',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SUPABASE_URL: 'http://localhost:54321',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        REDIS_URL: 'redis://localhost:6379',
        LS_API_KEY: 'test-key',
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test',
        DEFAULT_FROM_EMAIL: 'not-an-email',
        ADMIN_API_KEY: 'test-admin',
      };

      await expect(async () => {
        const { validateEnv } = await import('../config/env.js');
        validateEnv();
      }).rejects.toThrow();
    });
  });

  describe('Mock Mode', () => {
    it('should provide defaults when USE_MOCK_SERVICES is true', async () => {
      process.env = {
        NODE_ENV: 'test',
        USE_MOCK_SERVICES: 'true',
        // Only essential vars, everything else should use defaults
      };

      const { validateEnv } = await import('../config/env.js');
      const env = validateEnv();

      // Should not throw and should have default values
      expect(env.USE_MOCK_SERVICES).toBe(true);
      expect(env.DATABASE_URL).toBeDefined();
      expect(env.LS_API_KEY).toBeDefined();
    });
  });
});
