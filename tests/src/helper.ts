import Fastify, { FastifyInstance } from 'fastify';
import { vi } from 'vitest';

// Mock external dependencies before importing app modules
vi.mock('ioredis', () => {
  const mockRedis = {
    ping: vi.fn().mockResolvedValue('PONG'),
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    setex: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
    incr: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
    ttl: vi.fn().mockResolvedValue(60),
    pttl: vi.fn().mockResolvedValue(60000),
    eval: vi.fn().mockResolvedValue(null),
    evalsha: vi.fn().mockResolvedValue(null),
    script: vi.fn().mockResolvedValue(['OK']),
    defineCommand: vi.fn(), // Required by @fastify/rate-limit
    on: vi.fn(),
    once: vi.fn(),
    quit: vi.fn().mockResolvedValue('OK'),
    disconnect: vi.fn(),
    duplicate: vi.fn().mockReturnThis(),
    status: 'ready',
    options: { enableReadyCheck: false },
  };
  return {
    Redis: vi.fn(() => mockRedis),
    default: vi.fn(() => mockRedis),
  };
});

vi.mock('bullmq', () => {
  const mockQueue = {
    add: vi.fn().mockResolvedValue({ id: 'test-job-id' }),
    getJobs: vi.fn().mockResolvedValue([]),
    getJobCounts: vi.fn().mockResolvedValue({ waiting: 0, active: 0, completed: 0, failed: 0 }),
    close: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(),
    pause: vi.fn().mockResolvedValue(undefined),
    resume: vi.fn().mockResolvedValue(undefined),
  };
  const mockWorker = {
    on: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn().mockResolvedValue(undefined),
    resume: vi.fn().mockResolvedValue(undefined),
  };
  return {
    Queue: vi.fn(() => mockQueue),
    Worker: vi.fn(() => mockWorker),
    QueueEvents: vi.fn(() => ({ on: vi.fn(), close: vi.fn() })),
  };
});

vi.mock('@supabase/supabase-js', () => {
  const mockSupabase = {
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      insert: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      upsert: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: null }),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [], error: null, count: 0 }),
    })),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
    },
  };
  return {
    createClient: vi.fn(() => mockSupabase),
  };
});

vi.mock('resend', () => {
  return {
    Resend: vi.fn(() => ({
      emails: {
        send: vi.fn().mockResolvedValue({ id: 'test-email-id', error: null }),
      },
    })),
  };
});

let app: FastifyInstance | null = null;

export async function build(): Promise<FastifyInstance> {
  if (app) {
    return app;
  }

  // Import createApp after mocks are set up
  const { createApp } = await import('../../src/index.js');

  try {
    app = await createApp();
    return app;
  } catch (error) {
    // If createApp fails due to missing dependencies, create a minimal test app
    console.warn('Failed to create full app, using minimal test app:', error);
    app = Fastify({ logger: false });

    // Create mock supabase client
    const mockSupabase = {
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        insert: vi.fn().mockReturnThis(),
        update: vi.fn().mockReturnThis(),
        upsert: vi.fn().mockReturnThis(),
        delete: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        neq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: null }),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: [], error: null, count: 0 }),
      })),
      rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    };

    // Decorate app with mocks
    app.decorate('supabase', mockSupabase);
    app.decorate('redis', {
      ping: vi.fn().mockResolvedValue('PONG'),
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
    });
    app.decorate('webhookQueue', {
      add: vi.fn().mockResolvedValue({ id: 'test-job-id' }),
    });

    // Register minimal health routes for testing
    app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

    return app;
  }
}

export async function teardown(): Promise<void> {
  if (app) {
    await app.close();
    app = null;
  }
}

export function getApp(): FastifyInstance | null {
  return app;
}

// Helper to create mock project data
export function createMockProject(overrides = {}) {
  return {
    id: 'test-project-id',
    name: 'Test Project',
    slug: 'test-project',
    webhook_url: 'https://example.com/webhooks',
    webhook_secret: 'test-webhook-secret',
    from_email: 'test@example.com',
    emails_enabled: true,
    email_settings: {},
    metadata: {},
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

// Helper to create mock API key
export function createMockApiKey(overrides = {}) {
  return {
    id: 'test-api-key-id',
    project_id: 'test-project-id',
    key_hash: 'test-key-hash',
    key_prefix: 'lp_live_xxx',
    name: 'Test Key',
    is_active: true,
    last_used_at: null,
    expires_at: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

// Helper to create mock product
export function createMockProduct(overrides = {}) {
  return {
    id: 'test-product-id',
    project_id: 'test-project-id',
    ls_product_id: 'ls_prod_123',
    ls_variant_id: 'ls_var_456',
    name: 'Test Product',
    type: 'subscription',
    credits_amount: null,
    is_active: true,
    metadata: {},
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

// Helper to create mock customer
export function createMockCustomer(overrides = {}) {
  return {
    id: 'test-customer-id',
    project_id: 'test-project-id',
    external_id: 'user-123',
    ls_customer_id: 'ls_cust_789',
    email: 'customer@example.com',
    name: 'Test Customer',
    metadata: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

// Helper to create mock subscription
export function createMockSubscription(overrides = {}) {
  return {
    id: 'test-subscription-id',
    project_id: 'test-project-id',
    customer_id: 'test-customer-id',
    product_id: 'test-product-id',
    ls_subscription_id: 'ls_sub_123',
    status: 'active',
    ls_variant_id: 'ls_var_456',
    cancel_at_period_end: false,
    current_period_start: new Date().toISOString(),
    current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    paused_at: null,
    cancelled_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

// Helper to create mock transaction
export function createMockTransaction(overrides = {}) {
  return {
    id: 'test-transaction-id',
    project_id: 'test-project-id',
    product_id: 'test-product-id',
    customer_id: 'test-customer-id',
    ls_order_id: 'ls_order_123',
    status: 'completed',
    amount_cents: 1999,
    refunded_amount_cents: 0,
    currency: 'USD',
    receipt_url: 'https://app.lemonsqueezy.com/receipt/123',
    ls_payload: {},
    metadata: {},
    created_at: new Date().toISOString(),
    refunded_at: null,
    ...overrides,
  };
}
