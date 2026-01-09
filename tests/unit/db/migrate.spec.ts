/**
 * Unit tests for database migration runner
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetEnvCache } from '../../../src/config/env.js';

// Mock the logger
vi.mock('../../../src/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

// Mock postgres-migrations
vi.mock('postgres-migrations', () => ({
  migrate: vi.fn(),
}));

// Mock pg Pool
vi.mock('pg', () => ({
  Pool: vi.fn(() => ({
    query: vi.fn(),
    end: vi.fn(),
  })),
}));

// Mock fs and path modules
vi.mock('fs', () => ({
  readFileSync: vi.fn(),
  readdirSync: vi.fn(() => [
    '001_initial_schema.sql',
    '002_add_credits_product_type.sql',
    '003_subscription_enhancements.sql',
    '004_credits_system.sql',
  ]),
}));

vi.mock('path', () => ({
  join: vi.fn((...args) => args.join('/')),
}));

describe('Database Migration Runner', () => {
  beforeEach(() => {
    // Reset environment cache before each test
    resetEnvCache();

    // Clear all mocks
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Reset environment after each test
    delete process.env.DATABASE_URL;
    delete process.env.USE_MOCK_SERVICES;
  });

  describe('runMigrations', () => {
    it('should skip migrations in mock mode', async () => {
      // Set mock mode
      process.env.USE_MOCK_SERVICES = 'true';

      // Import and run
      const { runMigrations } = await import('../../../src/db/migrate.js');
      await runMigrations();

      // Get logger module to verify calls
      const { logger } = await import('../../../src/utils/logger.js');

      // Verify migration was skipped
      expect(logger.info).toHaveBeenCalledWith(
        'Mock mode: Skipping database migrations'
      );
    });

    it('should throw error if DATABASE_URL is missing in production mode', async () => {
      // Set production mode but no DATABASE_URL
      process.env.USE_MOCK_SERVICES = 'false';
      delete process.env.DATABASE_URL;

      // Import and run
      const { runMigrations } = await import('../../../src/db/migrate.js');

      await expect(runMigrations()).rejects.toThrow(
        'DATABASE_URL environment variable is required for migrations'
      );
    });

    it('should run pending migrations when DATABASE_URL is provided', async () => {
      // Set production mode with DATABASE_URL
      process.env.USE_MOCK_SERVICES = 'false';
      process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';

      // Mock postgres-migrations to return 2 applied migrations
      const db = await import('postgres-migrations');
      (db.migrate as any).mockResolvedValue([
        '001_initial_schema.sql',
        '002_add_credits_product_type.sql',
      ]);

      // Import and run
      const { runMigrations } = await import('../../../src/db/migrate.js');
      await runMigrations();

      // Get logger module to verify calls
      const { logger } = await import('../../../src/utils/logger.js');

      // Verify migrations were run
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          applied: expect.arrayContaining([
            '001_initial_schema.sql',
            '002_add_credits_product_type.sql',
          ]),
        }),
        expect.stringContaining('Successfully applied 2 migration(s)')
      );
    });

    it('should log when no new migrations are needed', async () => {
      // Set production mode with DATABASE_URL
      process.env.USE_MOCK_SERVICES = 'false';
      process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';

      // Mock postgres-migrations to return no migrations (up to date)
      const db = await import('postgres-migrations');
      (db.migrate as any).mockResolvedValue([]);

      // Import and run
      const { runMigrations } = await import('../../../src/db/migrate.js');
      await runMigrations();

      // Get logger module to verify calls
      const { logger } = await import('../../../src/utils/logger.js');

      // Verify "up to date" message
      expect(logger.info).toHaveBeenCalledWith(
        'No new migrations to apply (database is up to date)'
      );
    });

    it('should be idempotent - re-running skips applied migrations', async () => {
      // Set production mode with DATABASE_URL
      process.env.USE_MOCK_SERVICES = 'false';
      process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';

      // First run - apply migrations
      const db = await import('postgres-migrations');
      (db.migrate as any).mockResolvedValueOnce([
        '001_initial_schema.sql',
      ]);

      const { runMigrations } = await import('../../../src/db/migrate.js');
      await runMigrations();

      // Second run - no migrations to apply (already applied)
      (db.migrate as any).mockResolvedValueOnce([]);

      await runMigrations();

      // Get logger module to verify calls
      const { logger } = await import('../../../src/utils/logger.js');

      // Verify second run reported "up to date"
      expect(logger.info).toHaveBeenCalledWith(
        'No new migrations to apply (database is up to date)'
      );
    });

    it('should throw error and log when migrations fail', async () => {
      // Set production mode with DATABASE_URL
      process.env.USE_MOCK_SERVICES = 'false';
      process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';

      // Mock postgres-migrations to throw error
      const db = await import('postgres-migrations');
      (db.migrate as any).mockRejectedValue(new Error('Migration failed: syntax error'));

      // Import and run
      const { runMigrations } = await import('../../../src/db/migrate.js');

      await expect(runMigrations()).rejects.toThrow();

      // Get logger module to verify error was logged
      const { logger } = await import('../../../src/utils/logger.js');

      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.any(String),
        }),
        'Database migrations failed'
      );
    });
  });

  describe('getPendingMigrations', () => {
    it('should return empty array in mock mode', async () => {
      // Set mock mode
      process.env.USE_MOCK_SERVICES = 'true';

      // Import and run
      const { getPendingMigrations } = await import('../../../src/db/migrate.js');
      const pending = await getPendingMigrations();

      expect(pending).toEqual([]);
    });

    it('should throw error if DATABASE_URL is missing', async () => {
      // Set production mode but no DATABASE_URL
      process.env.USE_MOCK_SERVICES = 'false';
      delete process.env.DATABASE_URL;

      // Import and run
      const { getPendingMigrations } = await import('../../../src/db/migrate.js');

      await expect(getPendingMigrations()).rejects.toThrow(
        'DATABASE_URL environment variable is required'
      );
    });

    it('should return all migrations when schema_migrations table does not exist', async () => {
      // Set production mode with DATABASE_URL
      process.env.USE_MOCK_SERVICES = 'false';
      process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';

      // Mock pg Pool to throw error for missing table
      const { Pool } = await import('pg');
      const mockPool = new (Pool as any)();
      mockPool.query = vi.fn().mockRejectedValue(
        new Error('relation "schema_migrations" does not exist')
      );
      mockPool.end = vi.fn();
      (Pool as any).mockReturnValue(mockPool);

      // Import and run
      const { getPendingMigrations } = await import('../../../src/db/migrate.js');
      const pending = await getPendingMigrations();

      // Should return all migration files
      expect(pending).toHaveLength(4);
      expect(pending).toContain('001_initial_schema.sql');
      expect(pending).toContain('004_credits_system.sql');
    });

    it('should return pending migrations when some are already applied', async () => {
      // Set production mode with DATABASE_URL
      process.env.USE_MOCK_SERVICES = 'false';
      process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';

      // Mock pg Pool to return applied migrations
      const { Pool } = await import('pg');
      const mockPool = new (Pool as any)();
      mockPool.query = vi.fn().mockResolvedValue({
        rows: [
          { name: '001_initial_schema.sql' },
          { name: '002_add_credits_product_type.sql' },
        ],
      });
      mockPool.end = vi.fn();
      (Pool as any).mockReturnValue(mockPool);

      // Import and run
      const { getPendingMigrations } = await import('../../../src/db/migrate.js');
      const pending = await getPendingMigrations();

      // Should return only pending migrations
      expect(pending).toContain('003_subscription_enhancements.sql');
      expect(pending).toContain('004_credits_system.sql');
      expect(pending).not.toContain('001_initial_schema.sql');
      expect(pending).not.toContain('002_add_credits_product_type.sql');
    });
  });
});
