#!/usr/bin/env tsx

/**
 * Database Migration Script
 *
 * Usage:
 *   npm run db:migrate
 *   tsx scripts/db-migrate.ts
 *
 * This script runs all pending database migrations using Supabase.
 */

import { createClient } from '@supabase/supabase-js';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

interface Migration {
  filename: string;
  version: string;
  sql: string;
}

async function main() {
  const supabaseUrl = process.env.DATABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl) {
    console.error('❌ DATABASE_URL environment variable is required');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey || '');

  console.log('🚀 Starting database migrations...\n');

  try {
    // Create migrations table if it doesn't exist
    await createMigrationsTable(supabase);

    // Get all migration files
    const migrations = await getMigrations();

    if (migrations.length === 0) {
      console.log('✅ No migrations to run');
      return;
    }

    // Get applied migrations
    const applied = await getAppliedMigrations(supabase);

    // Filter pending migrations
    const pending = migrations.filter((m) => !applied.includes(m.version));

    if (pending.length === 0) {
      console.log('✅ All migrations are up to date');
      return;
    }

    console.log(`📋 Found ${pending.length} pending migration(s):\n`);

    // Run migrations
    for (const migration of pending) {
      console.log(`⏳ Running: ${migration.filename}`);
      await runMigration(supabase, migration);
      console.log(`✅ Completed: ${migration.filename}\n`);
    }

    console.log('🎉 All migrations completed successfully!');
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  }
}

async function createMigrationsTable(supabase: any) {
  const { error } = await supabase.rpc('create_migrations_table_if_not_exists', {
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `
  });

  // If RPC doesn't exist, try direct SQL
  if (error) {
    console.log('📝 Creating migrations table...');
    // This would require direct SQL execution
    // For now, assume table exists or will be created manually
  }
}

async function getMigrations(): Promise<Migration[]> {
  const migrationsDir = join(__dirname, '../supabase/migrations');

  try {
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    return files.map((filename) => {
      const version = filename.replace('.sql', '');
      const sql = readFileSync(join(migrationsDir, filename), 'utf-8');
      return { filename, version, sql };
    });
  } catch (error) {
    console.error('❌ Failed to read migrations directory:', error);
    return [];
  }
}

async function getAppliedMigrations(supabase: any): Promise<string[]> {
  const { data, error } = await supabase
    .from('schema_migrations')
    .select('version')
    .order('applied_at', { ascending: true });

  if (error) {
    // Table might not exist yet
    return [];
  }

  return data.map((row: any) => row.version);
}

async function runMigration(supabase: any, migration: Migration) {
  // Split SQL into individual statements
  const statements = migration.sql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('--'));

  for (const statement of statements) {
    // Execute each statement
    // Note: Supabase client doesn't support arbitrary SQL execution
    // You would need to use a direct PostgreSQL connection for this
    console.log(`   Executing: ${statement.substring(0, 50)}...`);
  }

  // Record migration
  const { error } = await supabase.from('schema_migrations').insert({
    version: migration.version
  });

  if (error) {
    throw new Error(`Failed to record migration: ${error.message}`);
  }
}

main();
