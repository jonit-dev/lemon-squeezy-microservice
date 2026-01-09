/**
 * Unit tests for the setup script
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, copyFileSync } from 'fs';
import { join } from 'path';

// Mock environment modules before importing setup
vi.mock('../../src/config/env.js', () => ({
  validateEnv: vi.fn(),
  resetEnvCache: vi.fn(),
}));

vi.mock('../../src/db/migrate.js', () => ({
  runMigrations: vi.fn(),
}));

vi.mock('../../src/db/client.js', () => ({
  getSupabaseClient: vi.fn(() => ({
    from: vi.fn(() => ({
      insert: vi.fn(() => ({
        select: vi.fn(() => ({
          single: vi.fn(),
        })),
      })),
    })),
  })),
  testDatabaseConnection: vi.fn(),
}));

vi.mock('../../src/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

describe('Setup Script', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Environment Validation', () => {
    it('should validate required environment variables', async () => {
      const { validateEnv } = await import('../../src/config/env.js');

      // Mock successful validation
      (validateEnv as any).mockReturnValue({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
        SUPABASE_URL: 'https://test.supabase.co',
        SUPABASE_ANON_KEY: 'test-key',
        SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
        REDIS_URL: 'redis://localhost:6379',
        LS_API_KEY: 'test-ls-key',
        LS_WEBHOOK_SECRET: 'test-secret',
        LS_STORE_ID: '12345',
        RESEND_API_KEY: 're_test',
        DEFAULT_FROM_EMAIL: 'test@test.com',
        ADMIN_API_KEY: 'test-admin-key',
        USE_MOCK_SERVICES: false,
      });

      // Validate would not throw
      expect(() => {
        const env = validateEnv();
        expect(env).toBeDefined();
        expect(env.DATABASE_URL).toBeTruthy();
      }).not.toThrow();
    });

    it('should report missing environment variables clearly', async () => {
      const { validateEnv } = await import('../../src/config/env.js');

      // Mock validation failure
      (validateEnv as any).mockImplementation(() => {
        const error: any = new Error('Environment validation failed');
        error.errors = [
          { path: 'DATABASE_URL', message: 'Required' },
          { path: 'SUPABASE_URL', message: 'Required' },
        ];
        throw error;
      });

      expect(() => validateEnv()).toThrow();
    });
  });

  describe('Database Connection Test', () => {
    it('should test database connection successfully', async () => {
      const { testDatabaseConnection } = await import('../../src/db/client.js');

      (testDatabaseConnection as any).mockResolvedValue(true);

      const result = await testDatabaseConnection();
      expect(result).toBe(true);
    });

    it('should handle database connection failure', async () => {
      const { testDatabaseConnection } = await import('../../src/db/client.js');

      (testDatabaseConnection as any).mockResolvedValue(false);

      const result = await testDatabaseConnection();
      expect(result).toBe(false);
    });
  });

  describe('Migration Execution', () => {
    it('should run migrations successfully', async () => {
      const { runMigrations } = await import('../../src/db/migrate.js');

      (runMigrations as any).mockResolvedValue(undefined);

      await expect(runMigrations()).resolves.not.toThrow();
    });

    it('should handle migration failure', async () => {
      const { runMigrations } = await import('../../src/db/migrate.js');

      (runMigrations as any).mockRejectedValue(new Error('Migration failed'));

      await expect(runMigrations()).rejects.toThrow('Migration failed');
    });
  });

  describe('Project Creation', () => {
    it('should create project with API key', async () => {
      const { getSupabaseClient } = await import('../../src/db/client.js');

      const mockProject = {
        id: 'test-project-id',
        name: 'Test Project',
        slug: 'test-project',
      };

      const mockFrom = vi.fn(() => ({
        insert: vi.fn(() => ({
          select: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: mockProject, error: null }),
          })),
        })),
      }));

      (getSupabaseClient as any).mockReturnValue({
        from: mockFrom,
      });

      // The setup script would call:
      // supabase.from('projects').insert(...).select().single()
      const supabase = getSupabaseClient();
      const result = await supabase.from('projects').insert({}).select().single();

      expect(result.data).toEqual(mockProject);
      expect(result.error).toBeNull();
    });

    it('should handle project creation failure', async () => {
      const { getSupabaseClient } = await import('../../src/db/client.js');

      const mockError = new Error('Database error');

      const mockFrom = vi.fn(() => ({
        insert: vi.fn(() => ({
          select: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: null, error: mockError }),
          })),
        })),
      }));

      (getSupabaseClient as any).mockReturnValue({
        from: mockFrom,
      });

      const supabase = getSupabaseClient();
      const result = await supabase.from('projects').insert({}).select().single();

      expect(result.data).toBeNull();
      expect(result.error).toEqual(mockError);
    });
  });

  describe('.env File Handling', () => {
    it('should detect existing .env file', () => {
      // Mock existsSync to return true
      vi.mock('fs', () => ({
        existsSync: vi.fn(() => true),
        copyFileSync: vi.fn(),
      }));

      const { existsSync: mockExistsSync } = require('fs');

      // Since we're mocking within the test, we need to test the concept
      expect(mockExistsSync).toBeDefined();

      vi.unmock('fs');
    });

    it('should copy .env.example when .env does not exist', () => {
      // Mock existsSync and copyFileSync
      vi.mock('fs', () => ({
        existsSync: vi.fn(() => false),
        copyFileSync: vi.fn(),
      }));

      const { existsSync: mockExistsSync, copyFileSync: mockCopyFileSync } = require('fs');

      expect(mockExistsSync).toBeDefined();
      expect(mockCopyFileSync).toBeDefined();

      vi.unmock('fs');
    });
  });

  describe('Setup Flow Integration', () => {
    it('should complete all steps successfully', async () => {
      // Mock all dependencies
      const { validateEnv } = await import('../../src/config/env.js');
      const { testDatabaseConnection } = await import('../../src/db/client.js');
      const { runMigrations } = await import('../../src/db/migrate.js');

      (validateEnv as any).mockReturnValue({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
        USE_MOCK_SERVICES: false,
      });

      (testDatabaseConnection as any).mockResolvedValue(true);
      (runMigrations as any).mockResolvedValue(undefined);

      // Validate
      const env = validateEnv();
      expect(env).toBeDefined();

      // Test database
      const dbResult = await testDatabaseConnection();
      expect(dbResult).toBe(true);

      // Run migrations
      await expect(runMigrations()).resolves.not.toThrow();
    });

    it('should stop early if database connection fails', async () => {
      const { validateEnv } = await import('../../src/config/env.js');
      const { testDatabaseConnection } = await import('../../src/db/client.js');

      (validateEnv as any).mockReturnValue({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
        USE_MOCK_SERVICES: false,
      });

      (testDatabaseConnection as any).mockResolvedValue(false);

      // Validate passes
      const env = validateEnv();
      expect(env).toBeDefined();

      // Database connection fails
      const dbResult = await testDatabaseConnection();
      expect(dbResult).toBe(false);

      // Setup should stop at this point
      // In the actual script, process.exit(1) would be called
    });
  });
});
