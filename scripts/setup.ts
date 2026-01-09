/**
 * Interactive Tenant Setup Script
 *
 * This script helps new tenants set up their LemonPay microservice instance by:
 * 1. Checking for .env file and copying from .env.example if needed
 * 2. Validating required environment variables
 * 3. Testing database connection
 * 4. Running database migrations
 * 5. Optionally creating a project and API key
 */

import { existsSync, copyFileSync, readFileSync } from 'fs';
import { join } from 'path';
import { createInterface } from 'readline';
import { validateEnv } from '../src/config/env.js';
import { runMigrations } from '../src/db/migrate.js';
import { testDatabaseConnection } from '../src/db/client.js';
import { logger } from '../src/utils/logger.js';
import { getSupabaseClient } from '../src/db/client.js';
import { v4 as uuidv4 } from 'uuid';
import * as bcrypt from 'bcrypt';

/**
 * ANSI color codes for terminal output
 */
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

/**
 * Helper to print colored output
 */
function print(color: keyof typeof colors, message: string): void {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

/**
 * Helper to create a readline interface
 */
function createReadline() {
  return createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

/**
 * Helper to prompt for user input
 */
function question(query: string): Promise<string> {
  const rl = createReadline();
  return new Promise((resolve) => {
    rl.question(query, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/**
 * Helper to prompt for yes/no confirmation
 */
async function confirm(query: string): Promise<boolean> {
  const answer = await question(`${query} (y/n): `);
  return answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes';
}

/**
 * Step 1: Check for .env file
 */
async function checkEnvFile(): Promise<boolean> {
  print('cyan', '\n=== Step 1: Environment Configuration ===\n');

  const envPath = join(process.cwd(), '.env');
  const envExamplePath = join(process.cwd(), '.env.example');

  if (existsSync(envPath)) {
    print('green', '✓ .env file found');
    return true;
  }

  print('yellow', '⚠ No .env file found');

  if (!existsSync(envExamplePath)) {
    print('red', '✗ .env.example file not found. Cannot create .env file.');
    return false;
  }

  const shouldCreate = await confirm('Would you like to create .env from .env.example?');
  if (!shouldCreate) {
    print('yellow', 'Skipping .env creation');
    return false;
  }

  try {
    copyFileSync(envExamplePath, envPath);
    print('green', '✓ Created .env file from .env.example');
    print('yellow', '⚠ Please edit .env with your configuration before continuing');
    return false;
  } catch (error) {
    print('red', `✗ Failed to create .env: ${error}`);
    return false;
  }
}

/**
 * Step 2: Validate environment variables
 */
async function validateEnvironment(): Promise<boolean> {
  print('cyan', '\n=== Step 2: Environment Validation ===\n');

  try {
    validateEnv();
    print('green', '✓ All required environment variables are set');
    return true;
  } catch (error) {
    if (error instanceof Error) {
      print('red', '✗ Environment validation failed:');
      print('red', error.message);
    } else {
      print('red', `✗ Unknown error: ${error}`);
    }
    print('yellow', '\nPlease update your .env file with the required values and run setup again.');
    return false;
  }
}

/**
 * Step 3: Test database connection
 */
async function testDatabase(): Promise<boolean> {
  print('cyan', '\n=== Step 3: Database Connection ===\n');

  const isConnected = await testDatabaseConnection();

  if (isConnected) {
    print('green', '✓ Database connection successful');
    return true;
  } else {
    print('red', '✗ Database connection failed');
    print('yellow', '\nPlease check your DATABASE_URL and ensure the database is running.');
    return false;
  }
}

/**
 * Step 4: Run database migrations
 */
async function runMigrationsSetup(): Promise<boolean> {
  print('cyan', '\n=== Step 4: Database Migrations ===\n');

  try {
    await runMigrations();
    print('green', '✓ Database migrations completed successfully');
    return true;
  } catch (error) {
    print('red', `✗ Migration failed: ${error}`);
    return false;
  }
}

/**
 * Step 5: Optional project and API key creation
 */
async function createProjectAndKey(): Promise<boolean> {
  print('cyan', '\n=== Step 5: Optional - Create Project ===\n');

  const shouldCreate = await confirm('Would you like to create a project and API key?');
  if (!shouldCreate) {
    print('yellow', 'Skipping project creation');
    return true;
  }

  try {
    const projectName = await question('Enter project name: ');
    if (!projectName) {
      print('yellow', 'Project name cannot be empty, skipping');
      return true;
    }

    // Generate a slug from the project name
    const slug = projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const supabase = getSupabaseClient();

    // Create project
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .insert({
        id: uuidv4(),
        name: projectName,
        slug: slug,
        webhook_url: null,
        webhook_secret: null,
        from_email: null,
        emails_enabled: false,
        email_settings: {},
        metadata: {},
      })
      .select()
      .single();

    if (projectError || !project) {
      print('red', `✗ Failed to create project: ${projectError?.message || 'Unknown error'}`);
      return false;
    }

    print('green', `✓ Created project "${projectName}" (ID: ${project.id})`);

    // Generate API key
    const apiKeyRaw = `lp_live_${uuidv4().replace(/-/g, '').substring(0, 32)}`;
    const keyHash = Buffer.from(apiKeyRaw).toString('base64');
    const keyPrefix = apiKeyRaw.substring(0, 20) + '...';

    const { error: keyError } = await supabase.from('api_keys').insert({
      id: uuidv4(),
      project_id: project.id,
      key_hash: keyHash,
      key_prefix: keyPrefix,
      name: 'Default API Key',
      is_active: true,
      last_used_at: null,
      expires_at: null,
    });

    if (keyError) {
      print('red', `✗ Failed to create API key: ${keyError.message}`);
      return false;
    }

    print('green', '\n✓ Created default API key');
    print('bright', '\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    print('bright', '  IMPORTANT: Save your API key - it will not be shown again!');
    print('bright', '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    print('bright', `\n  API Key: ${colors.green}${apiKeyRaw}${colors.reset}`);
    print('bright', `\n  Project ID: ${colors.cyan}${project.id}${colors.reset}`);
    print('bright', '\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    return true;
  } catch (error) {
    print('red', `✗ Failed to create project: ${error}`);
    return false;
  }
}

/**
 * Main setup flow
 */
async function main(): Promise<void> {
  console.log('\n');
  print('bright', '═══════════════════════════════════════════════════════════════');
  print('bright', '  LemonPay Microservice - Interactive Tenant Setup');
  print('bright', '═══════════════════════════════════════════════════════════════');

  // Track which steps succeeded
  const results: Record<string, boolean> = {};

  // Step 1: Check .env file
  results.env = await checkEnvFile();
  if (!results.env) {
    print('yellow', '\nSetup paused. Please update your .env file and run setup again.');
    process.exit(0);
  }

  // Step 2: Validate environment
  results.validation = await validateEnvironment();
  if (!results.validation) {
    process.exit(1);
  }

  // Step 3: Test database
  results.database = await testDatabase();
  if (!results.database) {
    process.exit(1);
  }

  // Step 4: Run migrations
  results.migrations = await runMigrationsSetup();
  if (!results.migrations) {
    process.exit(1);
  }

  // Step 5: Create project (optional)
  results.project = await createProjectAndKey();

  // Print summary
  console.log('\n');
  print('bright', '═══════════════════════════════════════════════════════════════');
  print('bright', '  Setup Summary');
  print('bright', '═══════════════════════════════════════════════════════════════');

  const allStepsPassed = Object.values(results).every((result) => result === true);

  for (const [step, passed] of Object.entries(results)) {
    const status = passed ? `${colors.green}✓ PASS${colors.reset}` : `${colors.red}✗ FAIL${colors.reset}`;
    const label = {
      env: 'Environment Configuration',
      validation: 'Environment Validation',
      database: 'Database Connection',
      migrations: 'Database Migrations',
      project: 'Project Creation',
    }[step] || step;
    console.log(`  ${label.padEnd(30)} ${status}`);
  }

  print('bright', '═══════════════════════════════════════════════════════════════');

  if (allStepsPassed) {
    print('green', '\n✓ Setup completed successfully!\n');
    print('cyan', 'Next steps:');
    print('cyan', '  1. Start the server: yarn dev');
    print('cyan', '  2. Check health: curl http://localhost:3000/health');
    print('cyan', '  3. Create a checkout session using your API key\n');
  } else {
    print('red', '\n✗ Setup completed with errors. Please fix the issues above and run setup again.\n');
    process.exit(1);
  }
}

// Run the setup
main().catch((error) => {
  print('red', `\n✗ Setup failed with unexpected error: ${error}`);
  process.exit(1);
});
