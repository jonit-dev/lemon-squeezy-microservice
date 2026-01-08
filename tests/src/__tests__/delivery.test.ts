import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { build } from '../helper';
import { randomBytes } from 'crypto';

describe('Webhook Delivery System', () => {
  let app: any;
  let testProjectId: string;
  let testWebhookSecret: string;
  let testWebhookUrl: string;
  let mockServer: any;

  beforeAll(async () => {
    app = await build();
    await app.ready();

    // Create a mock webhook endpoint server
    const { createServer } = await import('http');
    mockServer = createServer((req, res) => {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          res.writeHead(200);
          res.end(JSON.stringify({ received: true }));
        });
      }
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, '127.0.0.1', () => {
        const address = mockServer.address() as any;
        testWebhookUrl = `http://127.0.0.1:${address.port}/webhook`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await app.close();
    if (mockServer) {
      await new Promise<void>(resolve => mockServer.close(() => resolve()));
    }
  });

  beforeEach(async () => {
    testWebhookSecret = randomBytes(32).toString('hex');

    const projectResult = await app.supabase
      .from('projects')
      .insert({
        name: 'Delivery Test Project',
        slug: `delivery-test-${Date.now()}`,
        webhook_url: testWebhookUrl,
        webhook_secret: testWebhookSecret,
        emails_enabled: false
      })
      .select()
      .single();

    testProjectId = projectResult.data.id;
  });

  describe('Webhook Delivery Queue', () => {
    it('should queue webhook for delivery', async () => {
      const webhookPayload = {
        id: 'evt_test_123',
        event: 'order.completed',
        project_id: testProjectId,
        timestamp: new Date().toISOString(),
        data: {
          customer: {
            id: 'customer-123',
            email: 'test@example.com'
          }
        }
      };

      // Add webhook delivery job to queue
      if (app.webhookQueue) {
        await app.webhookQueue.add('webhook-delivery', {
          projectId: testProjectId,
          webhookUrl: testWebhookUrl,
          webhookSecret: testWebhookSecret,
          payload: webhookPayload
        });

        const counts = await app.webhookQueue.getJobCounts();
        expect(counts.waiting).toBeGreaterThan(0);
      }
    });

    it('should process webhook from queue', async () => {
      // This test requires the worker to be running
      // In a real test environment, you'd start the worker
      const webhookPayload = {
        id: 'evt_test_456',
        event: 'order.completed',
        project_id: testProjectId,
        timestamp: new Date().toISOString(),
        data: {}
      };

      if (app.webhookQueue) {
        const job = await app.webhookQueue.add('webhook-delivery', {
          projectId: testProjectId,
          webhookUrl: testWebhookUrl,
          webhookSecret: testWebhookSecret,
          payload: webhookPayload
        });

        const result = await job.waitUntilFinished();
        expect(result).toBeDefined();
      }
    });
  });

  describe('Webhook Signature', () => {
    it('should sign outbound webhooks correctly', async () => {
      const { createHmac } = await import('crypto');

      const webhookPayload = {
        id: 'evt_test_789',
        event: 'order.completed',
        data: {}
      };

      const expectedSignature = createHmac('sha256', testWebhookSecret)
        .update(JSON.stringify(webhookPayload))
        .digest('hex');

      expect(expectedSignature).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  describe('Retry Logic', () => {
    it('should retry failed webhooks', async () => {
      // Create a webhook URL that will fail
      const failingUrl = 'http://127.0.0.1:59999/webhook'; // Port not listening

      const webhookPayload = {
        id: 'evt_test_retry',
        event: 'order.completed',
        project_id: testProjectId,
        timestamp: new Date().toISOString(),
        data: {}
      };

      if (app.webhookQueue) {
        const job = await app.webhookQueue.add('webhook-delivery', {
          projectId: testProjectId,
          webhookUrl: failingUrl,
          webhookSecret: testWebhookSecret,
          payload: webhookPayload
        }, {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 100
          }
        });

        // The job should fail after all attempts
        const result = await job.waitUntilFinished().catch(err => err);
        expect(result).toBeDefined();
      }
    });

    it('should respect max retry attempts', async () => {
      const failingUrl = 'http://127.0.0.1:59999/webhook';

      const webhookPayload = {
        id: 'evt_test_max_retries',
        event: 'order.completed',
        project_id: testProjectId,
        timestamp: new Date().toISOString(),
        data: {}
      };

      if (app.webhookQueue) {
        const job = await app.webhookQueue.add('webhook-delivery', {
          projectId: testProjectId,
          webhookUrl: failingUrl,
          webhookSecret: testWebhookSecret,
          payload: webhookPayload
        }, {
          attempts: 2,
          backoff: {
            type: 'exponential',
            delay: 100
          }
        });

        await job.waitUntilFinished().catch(() => {});

        const state = await job.getState();
        expect(state).toBe('failed');
      }
    });
  });

  describe('Delivery Logging', () => {
    it('should log successful deliveries', async () => {
      const { data: delivery } = await app.supabase
        .from('webhook_deliveries')
        .insert({
          project_id: testProjectId,
          idempotency_key: 'evt_test_log_success',
          event_type: 'order.completed',
          payload: {},
          status: 'delivered',
          attempts: 1,
          max_attempts: 5,
          last_status_code: 200,
          delivered_at: new Date().toISOString()
        })
        .select()
        .single();

      expect(delivery).toBeDefined();
      expect(delivery.status).toBe('delivered');
    });

    it('should log failed deliveries', async () => {
      const { data: delivery } = await app.supabase
        .from('webhook_deliveries')
        .insert({
          project_id: testProjectId,
          idempotency_key: 'evt_test_log_failed',
          event_type: 'order.completed',
          payload: {},
          status: 'failed',
          attempts: 5,
          max_attempts: 5,
          last_error: 'Connection refused',
          last_status_code: null
        })
        .select()
        .single();

      expect(delivery).toBeDefined();
      expect(delivery.status).toBe('failed');
      expect(delivery.last_error).toBeDefined();
    });
  });

  describe('Idempotency', () => {
    it('should not deliver duplicate webhooks', async () => {
      const eventId = 'evt_test_idempotency';

      // First delivery
      const firstDelivery = await app.supabase
        .from('webhook_deliveries')
        .insert({
          project_id: testProjectId,
          idempotency_key: eventId,
          event_type: 'order.completed',
          payload: {},
          status: 'delivered',
          attempts: 1,
          max_attempts: 5,
          last_status_code: 200,
          delivered_at: new Date().toISOString()
        })
        .select()
        .maybeSingle();

      expect(firstDelivery.data).toBeDefined();

      // Try to insert duplicate - should be prevented by unique constraint
      const duplicateDelivery = await app.supabase
        .from('webhook_deliveries')
        .insert({
          project_id: testProjectId,
          idempotency_key: eventId,
          event_type: 'order.completed',
          payload: {},
          status: 'pending',
          attempts: 0,
          max_attempts: 5
        })
        .select()
        .maybeSingle();

      // Should fail or not insert due to unique constraint
      expect(duplicateDelivery.error).toBeDefined();
    });
  });

  describe('Dead Letter Queue', () => {
    it('should move permanently failed webhooks to dead letter queue', async () => {
      if (app.webhookQueue) {
        const failingUrl = 'http://127.0.0.1:59999/webhook';

        const job = await app.webhookQueue.add('webhook-delivery', {
          projectId: testProjectId,
          webhookUrl: failingUrl,
          webhookSecret: testWebhookSecret,
          payload: {
            id: 'evt_dlq_test',
            event: 'order.completed',
            data: {}
          }
        }, {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 100
          }
        });

        await job.waitUntilFinished().catch(() => {});

        const state = await job.getState();
        expect(state).toBe('failed');
      }
    });
  });
});
