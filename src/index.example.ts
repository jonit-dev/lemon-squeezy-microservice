/**
 * Example: How to register checkout and product routes
 *
 * This file demonstrates how to integrate the checkout and product routes
 * into your Fastify application.
 */

import Fastify from 'fastify';
import { checkoutRoutes } from './routes/checkout.js';
import { productRoutes } from './routes/products.js';

// Export buildApp for external use, or uncomment to run
export async function buildApp() {
  const app = Fastify({
    logger: true,
  });

  // Register CORS
  await app.register(import('@fastify/cors'), {
    origin: '*',
  });

  // Register authentication middleware (you need to implement this)
  app.addHook('onRequest', async (request, reply) => {
    const apiKey = request.headers['x-api-key'] as string;

    if (!apiKey) {
      return reply.status(401).send({
        error: 'unauthorized',
        message: 'Missing API key',
      });
    }

    // Validate API key and fetch project
    // This is where you'd implement your API key validation logic
    // For now, we'll attach a mock project to the request
    (request as any).project = {
      id: 'mock-project-id',
      name: 'Mock Project',
    };
  });

  // Register checkout routes
  await app.register(checkoutRoutes);

  // Register product routes
  await app.register(productRoutes);

  // Health check
  app.get('/health', async () => {
    return { status: 'ok', timestamp: new Date().toISOString() };
  });

  return app;
}

// Example usage
// Uncomment to run:
// async function _main() {
//   const app = await buildApp();
//
//   try {
//     await app.listen({ port: 3000, host: '0.0.0.0' });
//     console.log('Server listening on port 3000');
//   } catch (err) {
//     app.log.error(err);
//     process.exit(1);
//   }
// }
//
// // Uncomment to run
// _main();
