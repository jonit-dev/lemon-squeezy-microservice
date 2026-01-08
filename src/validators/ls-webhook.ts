import { z } from 'zod';

/**
 * Lemon Squeezy webhook payload schema
 */
export const lsWebhookPayloadSchema = z.object({
  meta: z.object({
    event_id: z.string(),
    event_name: z.string().optional(),
    custom_data: z.record(z.unknown()).optional(),
    test_mode: z.boolean(),
  }),
  data: z.object({
    type: z.string(),
    id: z.string(),
    attributes: z.record(z.unknown()),
    relationships: z
      .object({
        order: z.object({
          data: z.object({
            id: z.string(),
            type: z.string(),
          }),
        }),
        'first-subscription-item': z.object({
          data: z.object({
            id: z.string(),
            type: z.string(),
          }),
        }),
      })
      .optional(),
  }),
});

/**
 * Valid Lemon Squeezy webhook event types
 */
export const lsEventTypes = [
  'order.created',
  'order.updated',
  'order.completed',
  'order.refunded',
  'subscription.created',
  'subscription.updated',
  'subscription.cancelled',
  'subscription.expired',
  'subscription.paused',
  'subscription.resumed',
  'subscription.payment_failed',
  'subscription.payment_recovered',
] as const;

/**
 * Event type validator
 */
export const lsEventTypeSchema = z.enum(lsEventTypes);

/**
 * Signature header validation
 * Lemon Squeezy sends: "sha256=<hex_signature>"
 */
export const signatureHeaderSchema = z
  .string()
  .regex(/^sha256=[a-f0-9]{64}$/, {
    message: 'Invalid signature format. Expected: sha256=<hex_signature>',
  });

/**
 * X-Signature header validation
 */
export function validateSignatureHeader(signature: string): boolean {
  try {
    signatureHeaderSchema.parse(signature);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate webhook payload structure
 */
export function validateWebhookPayload(payload: unknown): boolean {
  try {
    lsWebhookPayloadSchema.parse(payload);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate event type
 */
export function isValidEventType(eventType: string): eventType is z.infer<typeof lsEventTypeSchema> {
  return lsEventTypes.includes(eventType as any);
}

/**
 * Extract and validate event type from payload
 */
export function extractEventType(payload: z.infer<typeof lsWebhookPayloadSchema>): string {
  const meta = payload.meta;
  const data = payload.data;

  // If Lemon Squeezy provides event_name, use it directly
  if (meta.event_name) {
    return meta.event_name;
  }

  // Lemon Squeezy event types are constructed as: {resource}.{action}
  // e.g., "order.completed", "subscription.created"
  const resourceType = data.type; // 'orders' or 'subscriptions'

  // For subscriptions, the event type depends on the status/attributes
  if (resourceType === 'subscriptions') {
    const attrs = data.attributes as Record<string, unknown>;

    // Determine event type from subscription attributes
    if (attrs.status === 'cancelled') {
      return 'subscription.cancelled';
    } else if (attrs.status === 'expired') {
      return 'subscription.expired';
    } else if (attrs.status === 'paused') {
      return 'subscription.paused';
    } else if (attrs.status === 'active' && attrs.resumed_at) {
      return 'subscription.resumed';
    } else if (attrs.status === 'past_due' || attrs.status === 'unpaid') {
      return 'subscription.payment_failed';
    }

    // Default to subscription.updated for other cases
    return 'subscription.updated';
  }

  if (resourceType === 'orders') {
    const attrs = data.attributes as Record<string, unknown>;

    if (attrs.status === 'refunded') {
      return 'order.refunded';
    } else if (attrs.status === 'completed') {
      return 'order.completed';
    }

    return 'order.updated';
  }

  throw new Error(`Unknown resource type: ${resourceType}`);
}

/**
 * Validate idempotency key format
 */
export const idempotencyKeySchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[a-zA-Z0-9_-]+$/, {
    message:
      'Idempotency key must contain only alphanumeric characters, hyphens, and underscores',
  });

/**
 * Validate external customer ID (from custom_data)
 */
export const externalIdSchema = z.string().min(1).max(255);

/**
 * Validate custom data in webhook
 */
export const customDataSchema = z
  .object({
    customer_id: externalIdSchema.optional(),
    project_id: z.string().min(1).max(255).optional(),
    product_id: z.string().min(1).max(255).optional(),
    metadata: z.record(z.unknown()).optional(),
  })
  .passthrough(); // Allow additional fields

/**
 * Extract customer external ID from custom_data
 */
export function extractExternalId(
  customData: Record<string, unknown> | undefined
): string | undefined {
  if (!customData) {
    return undefined;
  }

  try {
    const parsed = customDataSchema.parse(customData);
    return parsed.customer_id;
  } catch {
    return undefined;
  }
}
