#!/usr/bin/env tsx

/**
 * Database Seed Script
 *
 * Usage:
 *   npm run seed
 *   tsx scripts/seed.ts
 *
 * This script seeds the database with test data for development.
 */

import { createClient } from '@supabase/supabase-js';
import { randomBytes, createHash } from 'crypto';

interface SeedData {
  projects: any[];
  apiKeys: any[];
  products: any[];
  customers: any[];
  subscriptions: any[];
  transactions: any[];
}

async function main() {
  const supabaseUrl = process.env.DATABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl) {
    console.error('❌ DATABASE_URL environment variable is required');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey || '');

  console.log('🌱 Starting database seed...\n');

  try {
    // Generate seed data
    const seedData = generateSeedData();

    // Clear existing test data (optional - comment out if you want to preserve data)
    await clearTestData(supabase);

    // Insert seed data
    await insertSeedData(supabase, seedData);

    console.log('\n🎉 Database seeded successfully!');
    console.log('\n📝 Test credentials:');
    console.log('   Project: Test Project');
    console.log('   API Key: lp_test_seed_key_12345678901234567890');
    console.log('   Webhook Secret: test_webhook_secret_1234567890123456789012345678901234567890123456789012345678');
  } catch (error) {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  }
}

function generateSeedData(): SeedData {
  const projectId = '00000000-0000-0000-0000-000000000001';
  const webhookSecret = 'test_webhook_secret_1234567890123456789012345678901234567890123456789012345678';
  const apiKey = 'lp_test_seed_key_12345678901234567890';
  const apiKeyHash = createHash('sha256').update(apiKey).digest('hex');

  return {
    projects: [
      {
        id: projectId,
        name: 'Test Project',
        slug: 'test-project',
        webhook_url: 'https://example.com/webhook',
        webhook_secret: webhookSecret,
        from_email: 'billing@example.com',
        emails_enabled: true,
        email_settings: {
          payment_success: true,
          payment_failed: true,
          subscription_created: true,
          subscription_renewed: false,
          subscription_cancelled: true,
          subscription_expiring: true,
          refund_issued: true
        },
        metadata: { environment: 'test' },
        created_at: new Date().toISOString()
      }
    ],
    apiKeys: [
      {
        id: '00000000-0000-0000-0000-000000000002',
        project_id: projectId,
        key_hash: apiKeyHash,
        key_prefix: 'lp_test_',
        name: 'Test API Key',
        is_active: true,
        created_at: new Date().toISOString()
      }
    ],
    products: [
      {
        id: '00000000-0000-0000-0000-000000000003',
        project_id: projectId,
        ls_product_id: '123456',
        ls_variant_id: '789012',
        name: 'Pro Monthly',
        type: 'subscription',
        is_active: true,
        created_at: new Date().toISOString()
      },
      {
        id: '00000000-0000-0000-0000-000000000004',
        project_id: projectId,
        ls_product_id: '234567',
        ls_variant_id: '890123',
        name: '100 Credits',
        type: 'credits',
        credits_amount: 100,
        is_active: true,
        created_at: new Date().toISOString()
      },
      {
        id: '00000000-0000-0000-0000-000000000005',
        project_id: projectId,
        ls_product_id: '345678',
        ls_variant_id: '901234',
        name: 'One-Time Purchase',
        type: 'one_time',
        is_active: true,
        created_at: new Date().toISOString()
      }
    ],
    customers: [
      {
        id: '00000000-0000-0000-0000-000000000006',
        project_id: projectId,
        external_id: 'customer_test_001',
        ls_customer_id: 'ls_cust_001',
        email: 'test@example.com',
        name: 'Test Customer',
        metadata: { source: 'seed' },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: '00000000-0000-0000-0000-000000000007',
        project_id: projectId,
        external_id: 'customer_test_002',
        ls_customer_id: 'ls_cust_002',
        email: 'pro@example.com',
        name: 'Pro Customer',
        metadata: { source: 'seed' },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ],
    subscriptions: [
      {
        id: '00000000-0000-0000-0000-000000000008',
        project_id: projectId,
        customer_id: '00000000-0000-0000-0000-000000000007',
        product_id: '00000000-0000-0000-0000-000000000003',
        ls_subscription_id: 'ls_sub_001',
        ls_variant_id: '789012',
        status: 'active',
        cancel_at_period_end: false,
        current_period_start: new Date().toISOString(),
        current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ],
    transactions: [
      {
        id: '00000000-0000-0000-0000-000000000009',
        project_id: projectId,
        product_id: '00000000-0000-0000-0000-000000000004',
        customer_id: '00000000-0000-0000-0000-000000000006',
        ls_order_id: 'ls_order_001',
        status: 'completed',
        amount_cents: 999,
        refunded_amount_cents: 0,
        currency: 'USD',
        receipt_url: 'https://lemonsqueezy.com/receipt/test',
        metadata: { source: 'seed' },
        created_at: new Date().toISOString()
      },
      {
        id: '00000000-0000-0000-0000-000000000010',
        project_id: projectId,
        product_id: '00000000-0000-0000-0000-000000000005',
        customer_id: '00000000-0000-0000-0000-000000000006',
        ls_order_id: 'ls_order_002',
        status: 'completed',
        amount_cents: 4999,
        refunded_amount_cents: 0,
        currency: 'USD',
        receipt_url: 'https://lemonsqueezy.com/receipt/test2',
        metadata: { source: 'seed' },
        created_at: new Date().toISOString()
      }
    ]
  };
}

async function clearTestData(supabase: any) {
  console.log('🧹 Clearing existing test data...');

  const tables = [
    'transactions',
    'subscriptions',
    'customers',
    'products',
    'api_keys',
    'projects'
  ];

  for (const table of tables) {
    // Delete only test data (where name/slug contains 'test')
    const { error } = await supabase
      .from(table)
      .delete()
      .or('name.ilike.%test%,slug.ilike.%test%,external_id.ilike.%test%');

    if (error && error.code !== 'PGRST116') {
      console.warn(`   Warning clearing ${table}:`, error.message);
    }
  }

  console.log('✅ Test data cleared\n');
}

async function insertSeedData(supabase: any, seedData: SeedData) {
  console.log('📊 Inserting seed data...\n');

  // Insert projects
  console.log('   Inserting projects...');
  for (const project of seedData.projects) {
    const { error } = await supabase.from('projects').insert(project);
    if (error) throw error;
  }
  console.log('   ✅ Projects inserted\n');

  // Insert API keys
  console.log('   Inserting API keys...');
  for (const apiKey of seedData.apiKeys) {
    const { error } = await supabase.from('api_keys').insert(apiKey);
    if (error) throw error;
  }
  console.log('   ✅ API keys inserted\n');

  // Insert products
  console.log('   Inserting products...');
  for (const product of seedData.products) {
    const { error } = await supabase.from('products').insert(product);
    if (error) throw error;
  }
  console.log('   ✅ Products inserted\n');

  // Insert customers
  console.log('   Inserting customers...');
  for (const customer of seedData.customers) {
    const { error } = await supabase.from('customers').insert(customer);
    if (error) throw error;
  }
  console.log('   ✅ Customers inserted\n');

  // Insert subscriptions
  console.log('   Inserting subscriptions...');
  for (const subscription of seedData.subscriptions) {
    const { error } = await supabase.from('subscriptions').insert(subscription);
    if (error) throw error;
  }
  console.log('   ✅ Subscriptions inserted\n');

  // Insert transactions
  console.log('   Inserting transactions...');
  for (const transaction of seedData.transactions) {
    const { error } = await supabase.from('transactions').insert(transaction);
    if (error) throw error;
  }
  console.log('   ✅ Transactions inserted\n');
}

main();
