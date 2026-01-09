/**
 * Example integration of webhook routes with Fastify
 *
 * This file demonstrates how to integrate the webhook routes
 * into your main Fastify application.
 */

import Fastify from 'fastify';
import { createClient } from '@supabase/supabase-js';
import { registerWebhookRoutes } from './lemonsqueezy';
import { Database } from '../../types/database';

/**
 * Create and configure the Fastify app with webhook routes
 */
export async function createApp() {
  const app = Fastify({
    logger: true,
  });

  // Initialize Supabase client
  const supabaseUrl = process.env.DATABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_KEY || '';
  const supabase = createClient(supabaseUrl, supabaseKey) as unknown as Database;

  // Register webhook routes
  await registerWebhookRoutes(app, supabase);

  // Add health check endpoint
  app.get('/health', async (_request, _reply) => {
    return { status: 'ok', timestamp: new Date().toISOString() };
  });

  return app;
}

/**
 * Start the server
 */
export async function startServer() {
  const app = await createApp();

  const port = parseInt(process.env.PORT || '3000', 10);
  const host = process.env.HOST || '0.0.0.0';

  try {
    await app.listen({ port, host });
    console.log(`Server listening on ${host}:${port}`);
    console.log(`Webhook endpoint: http://${host}:${port}/webhooks/lemonsqueezy`);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }

  return app;
}

// Start server if this file is run directly
if (require.main === module) {
  startServer();
}
