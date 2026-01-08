/**
 * Fastify type augmentations
 */

import { FastifyRequest } from 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    startTime?: number;
  }
}
