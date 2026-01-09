/**
 * Database Migration Runner
 *
 * Automatically runs SQL migrations on startup using postgres-migrations.
 * Migrations are tracked in a schema_migrations table to ensure idempotency.
 *
 * In mock mode, migrations are skipped (in-memory database has no schema).
 */

import { Pool } from 'pg';
import * as db from 'postgres-migrations';
import { isMockMode } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { readdirSync } from 'fs';
import { join } from 'path';

/**
 * Run database migrations on startup
 *
 * This function:
 * 1. Skips migrations in mock mode (in-memory DB)
 * 2. Connects to PostgreSQL via DATABASE_URL
 * 3. Reads SQL files from /supabase/migrations/
 * 4. Applies pending migrations tracked in schema_migrations table
 * 5. Throws on error (stops server startup)
 *
 * @throws Error if migrations fail
 */
export async function runMigrations(): Promise<void> {
  // Skip migrations in mock mode
  if (isMockMode()) {
    logger.info('Mock mode: Skipping database migrations');
    return;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required for migrations');
  }

  logger.info('Running database migrations...');

  try {
    // Create PostgreSQL connection pool
    const pool = new Pool({
      connectionString: databaseUrl,
    });

    // Get migrations directory path
    // The migrations are in /supabase/migrations/ relative to project root
    const migrationsDir = join(process.cwd(), 'supabase', 'migrations');

    // List migration files for logging
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    logger.debug(
      { migrationFiles },
      `Found ${migrationFiles.length} migration file(s)`
    );

    // Run migrations
    // postgres-migrations will:
    // 1. Create schema_migrations table if it doesn't exist
    // 2. Track which migrations have been applied
    // 3. Only run new migrations (idempotent)
    const appliedMigrations = await db.migrate(
      {
        client: pool,
      },
      migrationsDir
    );

    // Log results
    if (appliedMigrations.length === 0) {
      logger.info('No new migrations to apply (database is up to date)');
    } else {
      logger.info(
        { applied: appliedMigrations },
        `Successfully applied ${appliedMigrations.length} migration(s)`
      );
    }

    // Close the pool
    await pool.end();

    logger.info('Migrations completed successfully');
  } catch (error) {
    logger.error(
      { error: error instanceof Error ? error.message : String(error) },
      'Database migrations failed'
    );
    throw new Error(
      `Database migrations failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Get the list of pending migrations (not yet applied)
 *
 * This is useful for logging and debugging. It checks the database
 * for which migrations have been applied and compares to the files.
 *
 * @returns List of pending migration file names
 */
export async function getPendingMigrations(): Promise<string[]> {
  if (isMockMode()) {
    return [];
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  try {
    const pool = new Pool({
      connectionString: databaseUrl,
    });

    // Get all migration files
    const migrationsDir = join(process.cwd(), 'supabase', 'migrations');
    const allFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    // Get applied migrations from schema_migrations table
    const result = await pool.query(
      'SELECT name FROM schema_migrations ORDER BY run_on'
    );

    await pool.end();

    const appliedFiles = new Set(result.rows.map((row) => row.name));
    const pendingFiles = allFiles.filter((f) => !appliedFiles.has(f));

    return pendingFiles;
  } catch (error) {
    // If schema_migrations table doesn't exist, all migrations are pending
    if (
      error instanceof Error &&
      error.message.includes('relation "schema_migrations" does not exist')
    ) {
      const migrationsDir = join(process.cwd(), 'supabase', 'migrations');
      return readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();
    }
    throw error;
  }
}

export default runMigrations;
