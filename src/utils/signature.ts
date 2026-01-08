import crypto from 'crypto';

/**
 * Verify HMAC signature from webhook
 * @param payload - Raw request body as string
 * @param signature - Signature from X-Signature header
 * @param secret - Webhook signing secret
 * @returns true if signature is valid
 */
export function verifySignature(
  payload: string,
  signature: string,
  secret: string
): boolean {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payload);
  const digest = hmac.digest('hex');

  // Signatures must be same length (64 hex chars for sha256)
  if (signature.length !== digest.length) {
    return false;
  }

  // Use timing-safe comparison to prevent timing attacks
  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(digest)
    );
  } catch {
    return false;
  }
}

/**
 * Create HMAC signature for outbound webhooks
 * @param payload - JSON payload object
 * @param secret - Webhook signing secret
 * @returns Hex signature string
 */
export function createSignature(
  payload: Record<string, unknown>,
  secret: string
): string {
  const payloadString = JSON.stringify(payload);
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payloadString);
  return hmac.digest('hex');
}

/**
 * Extract signature from X-Signature header
 * Lemon Squeezy sends: "sha256=<signature>"
 * @param header - Raw X-Signature header value
 * @returns Signature hex string without algorithm prefix
 */
export function extractSignature(header: string): string {
  if (!header) {
    throw new Error('Missing signature header');
  }

  // Handle both "sha256=<sig>" and raw "<sig>" formats
  if (header.startsWith('sha256=')) {
    return header.slice(7);
  }

  return header;
}
