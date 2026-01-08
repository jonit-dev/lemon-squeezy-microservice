#!/usr/bin/env tsx

/**
 * API Key Generator Script
 *
 * Usage:
 *   npm run generate-key
 *   tsx scripts/generate-key.ts
 *
 * This script generates a new API key for a project.
 */

import { createClient } from '@supabase/supabase-js';
import { randomBytes, createHash } from 'crypto';
import readline from 'readline';

interface ApiKeyInfo {
  key: string;
  prefix: string;
  hash: string;
}

async function prompt(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  console.log('\n🔑 API Key Generator\n');

  const supabaseUrl = process.env.DATABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl) {
    console.error('❌ DATABASE_URL environment variable is required');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey || '');

  try {
    // Get project ID
    const projectId = await prompt('Enter project ID (or leave empty to list projects): ');

    if (!projectId) {
      // List available projects
      console.log('\n📋 Available projects:\n');
      const { data: projects, error } = await supabase
        .from('projects')
        .select('id, name, slug')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('❌ Failed to fetch projects:', error.message);
        process.exit(1);
      }

      if (!projects || projects.length === 0) {
        console.log('   No projects found. Create a project first.');
        process.exit(0);
      }

      projects.forEach((project: any, index: number) => {
        console.log(`   ${index + 1}. ${project.name} (${project.slug})`);
        console.log(`      ID: ${project.id}\n`);
      });

      const selection = await prompt('\nSelect project number: ');
      const selectedIndex = parseInt(selection) - 1;

      if (selectedIndex < 0 || selectedIndex >= projects.length) {
        console.error('❌ Invalid selection');
        process.exit(1);
      }

      const selectedProject = projects[selectedIndex];
      generateApiKey(supabase, selectedProject.id, selectedProject.name);
    } else {
      // Get project details
      const { data: project, error } = await supabase
        .from('projects')
        .select('id, name')
        .eq('id', projectId)
        .single();

      if (error || !project) {
        console.error('❌ Project not found');
        process.exit(1);
      }

      generateApiKey(supabase, project.id, project.name);
    }
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
}

async function generateApiKey(supabase: any, projectId: string, projectName: string) {
  console.log(`\n🔐 Generating API key for: ${projectName}\n`);

  // Generate API key
  const apiKeyInfo = generateApiKeyRaw();

  // Get key name
  const keyName = await prompt('Enter key name (e.g., "Production Key"): ');

  // Insert into database
  console.log('\n💾 Storing API key in database...');

  const { data, error } = await supabase
    .from('api_keys')
    .insert({
      project_id: projectId,
      key_hash: apiKeyInfo.hash,
      key_prefix: apiKeyInfo.prefix,
      name: keyName || 'Generated API Key',
      is_active: true
    })
    .select()
    .single();

  if (error) {
    console.error('❌ Failed to store API key:', error.message);
    process.exit(1);
  }

  console.log('\n✅ API key generated successfully!\n');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📝 API Key Information:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`   ID:          ${data.id}`);
  console.log(`   Name:        ${data.name}`);
  console.log(`   Project:     ${projectName}`);
  console.log(`   Status:      Active`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('\n⚠️  IMPORTANT: Save your API key now! You won\'t be able to see it again.');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`\n   🔑 API Key: ${apiKeyInfo.key}`);
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  console.log('📚 Usage:');
  console.log('   curl -H "X-API-Key: YOUR_API_KEY" http://localhost:3000/v1/products');
  console.log('');
}

function generateApiKeyRaw(): ApiKeyInfo {
  const isTest = process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development';
  const prefix = isTest ? 'lp_test_' : 'lp_live_';
  const secret = randomBytes(32).toString('hex');
  const key = `${prefix}${secret}`;
  const hash = createHash('sha256').update(key).digest('hex');

  return {
    key,
    prefix,
    hash
  };
}

// Allow running directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export { generateApiKeyRaw };
export type { ApiKeyInfo };
