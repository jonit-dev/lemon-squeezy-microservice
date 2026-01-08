import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { WebhookProcessor } from '../../services/webhook-processor';
import { IdempotencyService } from '../../services/idempotency';
import { Database } from '../../types/database';
import { verifySignature, extractSignature } from '../../utils/signature';
import { LSWebhookPayload } from '../../types/lemonsqueezy';
import {
  validateWebhookPayload,
  isValidEventType,
  extractEventType,
} from '../../validators/ls-webhook';

/**
 * Register Lemon Squeezy webhook routes
 */
export async function registerWebhookRoutes(
  app: FastifyInstance,
  db: Database
) {
  const webhookProcessor = new WebhookProcessor(db);
  const idempotencyService = new IdempotencyService(db);

  /**
   * Lemon Squeezy webhook endpoint
   * POST /webhooks/lemonsqueezy
   */
  app.post(
    '/webhooks/lemonsqueezy',
    {
      config: {
        // Disable authentication for webhook endpoints
        // They are authenticated via HMAC signature
        requiresAuth: false,
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        // Get signature from header
        const signatureHeader = request.headers['x-signature'] as string;

        if (!signatureHeader) {
          app.log.error({ error: 'Missing signature header' });
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing X-Signature header',
          });
        }

        // Extract raw body for signature verification
        const rawBody = (request as any).rawBody;
        const payloadString = typeof rawBody === 'string'
          ? rawBody
          : JSON.stringify(request.body);

        // Get the default webhook secret from env
        // In production, you would also validate against a project-specific secret
        const webhookSecret = process.env.LS_WEBHOOK_SECRET || 'default-webhook-secret';

        try {
          const signature = extractSignature(signatureHeader);
          const isValid = verifySignature(payloadString, signature, webhookSecret);

          if (!isValid) {
            app.log.error({
              error: 'Invalid signature',
              signatureHeader,
            });
            // Use 403 Forbidden for invalid signature (to distinguish from 401 for missing API key)
            return reply.status(403).send({
              error: 'forbidden',
              message: 'Invalid webhook signature',
            });
          }
        } catch (error) {
          app.log.error({
            error: 'Signature verification failed',
            message: error instanceof Error ? error.message : 'Unknown error',
          });
          // Use 403 Forbidden for signature verification failure
          return reply.status(403).send({
            error: 'forbidden',
            message: 'Signature verification failed',
          });
        }

        // Validate payload structure
        const payload = request.body as LSWebhookPayload;

        // Check if payload is not an object (e.g., plain string for malformed JSON)
        if (typeof payload !== 'object' || payload === null) {
          app.log.error({ error: 'Malformed payload', payloadType: typeof payload });
          return reply.status(400).send({
            error: 'validation_error',
            message: 'Invalid webhook payload structure',
          });
        }

        if (!validateWebhookPayload(payload)) {
          app.log.error({ error: 'Invalid payload structure', payload });
          return reply.status(400).send({
            error: 'validation_error',
            message: 'Invalid webhook payload structure',
          });
        }

        // Extract event type
        const eventType = extractEventType(payload);

        if (!isValidEventType(eventType)) {
          app.log.error({ error: 'Unknown event type', eventType });
          return reply.status(400).send({
            error: 'validation_error',
            message: `Unknown event type: ${eventType}`,
          });
        }

        // Check idempotency (prevent duplicate processing)
        const eventId = payload.meta.event_id;
        const cachedResult = await idempotencyService.checkProcessed(eventId);

        if (cachedResult) {
          app.log.info({
            message: 'Duplicate webhook event',
            eventId,
            eventType,
          });
          // Return cached result
          return reply.status(200).send({
            message: 'Event already processed',
            cached: true,
            result: cachedResult.result,
          });
        }

        // Process the event
        app.log.info({
          message: 'Processing webhook event',
          eventType,
          eventId,
          testMode: payload.meta.test_mode,
        });

        const processingResult = await webhookProcessor.processEvent(
          payload,
          eventType
        );

        // Log processing result for debugging
        if (!processingResult.success) {
          app.log.error({
            message: 'Webhook event processing failed',
            eventType,
            eventId,
            error: processingResult.error,
          });
        }

        // Queue webhook for delivery to project's webhook URL
        const projectId = payload.meta.custom_data?.project_id as string;
        if (projectId && processingResult.success) {
          try {
            // Get project webhook URL from database
            const { data: project } = await db
              .from('projects')
              .select('webhook_url, webhook_secret')
              .eq('id', projectId)
              .single();

            if (project?.webhook_url) {
              // Insert webhook delivery record
              await db.from('webhook_deliveries').insert({
                project_id: projectId,
                event_type: eventType,
                payload: payload as any,
                status: 'pending',
                attempts: 0,
                max_attempts: 3,
                created_at: new Date().toISOString(),
              });
            }
          } catch (deliveryError) {
            app.log.error({
              error: 'Failed to queue webhook delivery',
              message: deliveryError instanceof Error ? deliveryError.message : 'Unknown error',
            });
            // Don't fail the webhook processing if delivery queuing fails
          }
        }

        // Mark as processed (cache result)
        await idempotencyService.markProcessed(
          eventId,
          eventType,
          processingResult
        );

        // Log processing result
        if (processingResult.success) {
          app.log.info({
            message: 'Webhook processed successfully',
            eventType,
            eventId,
            data: processingResult.data,
          });
        } else {
          app.log.error({
            message: 'Webhook processing failed',
            eventType,
            eventId,
            error: processingResult.error,
          });
        }

        // Return success response
        // Even if processing failed, we return 200 to prevent LS from retrying
        // (the error is logged and can be handled manually)
        return reply.status(200).send({
          received: true,
          eventType,
          eventId,
          success: processingResult.success,
          error: processingResult.error,
        });
      } catch (error) {
        app.log.error({
          error: 'Webhook processing error',
          message: error instanceof Error ? error.message : 'Unknown error',
          stack: error instanceof Error ? error.stack : undefined,
        });

        // Return 200 to prevent retries (error is logged)
        return reply.status(200).send({
          received: true,
          error: 'Webhook processing failed',
        });
      }
    }
  );

  /**
   * Test webhook endpoint
   * GET /webhooks/lemonsqueezy/test
   * Returns a test payload for testing webhook handling
   */
  app.get('/webhooks/lemonsqueezy/test', async (request, reply) => {
    return reply.status(200).send({
      message: 'Lemon Squeezy webhook endpoint is ready',
      endpoint: '/webhooks/lemonsqueezy',
      method: 'POST',
      headers: {
        'X-Signature': 'sha256=<signature>',
      },
      testPayload: {
        meta: {
          event_id: 'test_event_id',
          test_mode: true,
        },
        data: {
          type: 'orders',
          id: 'test_order_id',
          attributes: {
            identifier: 'TEST-ORDER-001',
            user_id: '12345',
            user_name: 'Test Customer',
            user_email: 'test@example.com',
            currency: 'USD',
            total: 19.99,
            status: 'completed',
            refunded: false,
            created_at: new Date().toISOString(),
          },
        },
      },
    });
  });

  /**
   * Webhook health check
   * GET /webhooks/health
   */
  app.get('/webhooks/health', async (request, reply) => {
    try {
      // Check idempotency service
      const stats = await idempotencyService.getStats();

      return reply.status(200).send({
        status: 'ok',
        timestamp: new Date().toISOString(),
        idempotency: stats,
      });
    } catch (error) {
      return reply.status(500).send({
        status: 'error',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  app.log.info('Lemon Squeezy webhook routes registered');
}
