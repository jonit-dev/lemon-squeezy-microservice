/**
 * Fastify type augmentations
 */

import { FastifyRequest, FastifyInstance } from 'fastify';
import { Queue } from 'bullmq';
import { Database } from './database.js';
import { MockRedis, Redis as IORedis } from '../queue/connection.js';
import { MockQueue } from '../queue/mock-queue.js';
import { WebhookDeliveryJobData } from '../queue/webhook.queue.js';

declare module 'fastify' {
  interface FastifyRequest {
    startTime?: number;
  }

  interface FastifyInstance {
    supabase: Database;
    redis: IORedis | MockRedis;
    webhookQueue: Queue<WebhookDeliveryJobData, any, string> | MockQueue<WebhookDeliveryJobData>;
  }
}
