/**
 * Integration Test Setup
 *
 * This file provides utilities for setting up integration tests with mocked services.
 * Tests use the same singleton mocks as the application for shared state.
 */

// Increase max listeners to prevent warnings during tests
// Each test creates a new Fastify app which adds event listeners
process.setMaxListeners(50);

import { describe, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { createApp } from '../../src/index.js';
import { getSupabaseClient, MockSupabaseClient } from '../../src/db/client.js';
import { getDatabase } from '../../src/utils/database.js';
import { resetEnvCache } from '../../src/config/env.js';
import { resetRedisConnection } from '../../src/queue/connection.js';
import { resetWebhookQueue } from '../../src/queue/webhook.queue.js';
import { resetEmailQueue } from '../../src/queue/email.queue.js';
import type { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';

/**
 * Test context with access to app's singleton mocks
 */
export interface TestContext {
  app: FastifyInstance;
  mockSupabase: MockSupabaseClient;
  testProjectId: string;
  testApiKey: string;
  testApiKeyHash: string;
}

/**
 * Hash an API key using SHA-256 (matches auth middleware logic)
 */
function hashApiKey(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey).digest('hex');
}

/**
 * Generate a valid API key for testing
 * Must be at least 32 characters after the prefix to pass validation
 */
function generateTestApiKey(): string {
  const randomPart = crypto.randomBytes(24).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
  return `lp_test_${randomPart.padEnd(32, 'a')}`;
}

/**
 * Creates a test project with API key for authentication tests
 * Uses both MockSupabaseClient and InMemoryDatabase for full compatibility
 */
export function createTestProject(supabase: MockSupabaseClient) {
  const projectId = uuidv4();
  const rawApiKey = generateTestApiKey();
  const apiKeyHash = hashApiKey(rawApiKey);
  const apiKeyId = uuidv4();

  // Create project data for MockSupabaseClient (used by most routes)
  const supabaseProject = {
    id: projectId,
    name: 'Integration Test Project',
    slug: 'integration-test-project',
    webhook_url: 'https://test.example.com/webhooks',
    webhook_secret: 'test-webhook-secret',
    from_email: 'test@test.com',
    emails_enabled: true,
    email_settings: {},
    metadata: {},
    created_at: new Date().toISOString(),
  };

  const supabaseApiKey = {
    id: apiKeyId,
    project_id: projectId,
    key_hash: apiKeyHash,
    key_prefix: 'lp_test_',
    name: 'Integration Test API Key',
    is_active: true,
    last_used_at: null,
    expires_at: null,
    created_at: new Date().toISOString(),
  };

  // Insert into MockSupabaseClient (for data operations)
  supabase.from('projects').insert(supabaseProject);
  supabase.from('api_keys').insert(supabaseApiKey);

  // ALSO insert into InMemoryDatabase (for auth middleware)
  // This is the critical part - auth uses InMemoryDatabase, not MockSupabaseClient
  const db = getDatabase();

  // Project for InMemoryDatabase (different shape)
  const dbProject = {
    id: projectId,
    name: 'Integration Test Project',
    userId: 'test_user_001',
    environment: 'test' as const,
    status: 'active' as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  db.projects.set(projectId, dbProject);

  // API Key for InMemoryDatabase (different shape)
  const dbApiKey = {
    id: apiKeyId,
    projectId: projectId,
    name: 'Integration Test API Key',
    keyPrefix: 'lp_test_',
    keyHash: apiKeyHash,
    lastFour: rawApiKey.slice(-4),
    status: 'active' as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  db.apiKeys.set(apiKeyId, dbApiKey);
  db.keyHashToId.set(apiKeyHash, apiKeyId);

  return {
    projectId,
    apiKey: rawApiKey,
    apiKeyHash,
  };
}

/**
 * Creates test products for a project
 */
export function createTestProducts(supabase: MockSupabaseClient, projectId: string) {
  const products = [
    {
      id: uuidv4(),
      project_id: projectId,
      ls_product_id: 'ls_prod_123',
      ls_variant_id: 'ls_var_456',
      name: 'Pro Monthly',
      type: 'subscription',
      credits_amount: null,
      is_active: true,
      metadata: {},
      created_at: new Date().toISOString(),
    },
    {
      id: uuidv4(),
      project_id: projectId,
      ls_product_id: 'ls_prod_789',
      ls_variant_id: 'ls_var_012',
      name: '100 Credits',
      type: 'credits',
      credits_amount: 100,
      is_active: true,
      metadata: {},
      created_at: new Date().toISOString(),
    },
  ];

  products.forEach(p => supabase.from('products').insert(p));
  return products;
}

/**
 * Creates a test customer for a project
 */
export function createTestCustomer(supabase: MockSupabaseClient, projectId: string) {
  const customer = {
    id: uuidv4(),
    project_id: projectId,
    external_id: 'ext_user_123',
    ls_customer_id: 'ls_cust_123',
    email: 'customer@test.com',
    name: 'Test Customer',
    metadata: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  supabase.from('customers').insert(customer);
  return customer;
}

/**
 * Creates a test subscription for a project
 */
export function createTestSubscription(
  supabase: MockSupabaseClient,
  projectId: string,
  customerId: string,
  productId: string
) {
  const subscription = {
    id: uuidv4(),
    project_id: projectId,
    customer_id: customerId,
    product_id: productId,
    ls_subscription_id: 'ls_sub_' + uuidv4().slice(0, 8),
    ls_variant_id: 'ls_var_456',
    status: 'active',
    cancel_at_period_end: false,
    current_period_start: new Date().toISOString(),
    current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    paused_at: null,
    cancelled_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  supabase.from('subscriptions').insert(subscription);
  return subscription;
}

/**
 * Creates a test transaction
 */
export function createTestTransaction(
  supabase: MockSupabaseClient,
  projectId: string,
  customerId: string,
  productId: string
) {
  const transaction = {
    id: uuidv4(),
    project_id: projectId,
    customer_id: customerId,
    product_id: productId,
    ls_order_id: 'ls_order_' + uuidv4().slice(0, 8),
    type: 'purchase',
    amount: 2999,
    currency: 'USD',
    status: 'completed',
    metadata: {},
    created_at: new Date().toISOString(),
  };

  supabase.from('transactions').insert(transaction);
  return transaction;
}

/**
 * Setup function for integration tests
 * Creates a Fastify app that uses the singleton mocks
 */
export async function setupTestApp(): Promise<TestContext> {
  // Reset all singletons first to clear any previous state
  resetEnvCache();
  resetRedisConnection();
  resetWebhookQueue();
  resetEmailQueue();

  // Ensure mock mode is enabled
  process.env.USE_MOCK_SERVICES = 'true';
  process.env.NODE_ENV = 'test';
  // Set webhook secret for signature verification
  process.env.LS_WEBHOOK_SECRET = 'test-webhook-secret';

  // Create the app (it will use singleton mocks)
  const app = await createApp();

  // Get the singleton MockSupabaseClient that the app uses
  const mockSupabase = getSupabaseClient() as MockSupabaseClient;

  // Clear any seeded data to ensure clean state for each test
  // The MockSupabaseClient constructor seeds test data, which can accumulate across tests
  mockSupabase._clearAllData();

  // Create test project and API key using the singleton
  const { projectId, apiKey, apiKeyHash } = createTestProject(mockSupabase);

  // Create test products
  createTestProducts(mockSupabase, projectId);

  return {
    app,
    mockSupabase,
    testProjectId: projectId,
    testApiKey: apiKey,
    testApiKeyHash: apiKeyHash,
  };
}

/**
 * Teardown function for integration tests
 */
export async function teardownTestApp(app: FastifyInstance) {
  await app.close();
}

/**
 * Helper to make authenticated requests
 * apiKey is required - pass context.testApiKey from your test
 */
export async function authenticatedRequest(
  app: FastifyInstance,
  apiKey: string,
  options: {
    method: string;
    url: string;
    payload?: any;
    headers?: Record<string, string>;
  }
) {
  const headers = {
    'x-api-key': apiKey,
    ...options.headers,
  };

  return app.inject({
    method: options.method,
    url: options.url,
    payload: options.payload,
    headers,
  });
}

/**
 * Generate a valid Lemon Squeezy webhook signature
 */
export function generateWebhookSignature(payload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
}
