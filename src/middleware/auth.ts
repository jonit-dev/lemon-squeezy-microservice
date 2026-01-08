/**
 * Authentication Middleware for Fastify
 * Validates API keys and attaches project context to requests
 */

import { apiKeyService } from '../services/api-keys.js';
import type { AuthenticatedRequest } from '../types/index.js';
import type { FastifyRequest, FastifyReply } from 'fastify';

/**
 * Authentication error class
 */
export class AuthError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

/**
 * Extract API key from request
 * Checks multiple sources: header, query parameter
 */
function extractApiKey(request: FastifyRequest): string | null {
  // Check X-API-Key header first
  const headerKey = request.headers['x-api-key'];
  if (headerKey && typeof headerKey === 'string') {
    return headerKey.trim();
  }

  // Check Authorization header with Bearer token
  const authHeader = request.headers['authorization'];
  if (authHeader && typeof authHeader === 'string') {
    if (authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
  }

  // Check query parameter (less secure, but convenient for testing)
  const queryKey = (request.query as any)?.api_key;
  if (queryKey && typeof queryKey === 'string') {
    return queryKey.trim();
  }

  return null;
}

/**
 * Authentication middleware for Fastify
 * Validates API keys and attaches project context to requests
 */
export const authMiddleware = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  try {
    // Extract API key
    const apiKey = extractApiKey(request);

    if (!apiKey) {
      return reply.status(401).send({
        success: false,
        error: {
          code: 'MISSING_API_KEY',
          message: 'API key is required. Include it in the X-API-Key header or Authorization: Bearer header.',
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
        },
      });
    }

    // Validate API key
    const validationResult = await apiKeyService.validateApiKey(apiKey);

    if (!validationResult) {
      return reply.status(401).send({
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'Invalid or expired API key.',
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
        },
      });
    }

    const { project, apiKey: apiKeyRecord } = validationResult;

    // Attach to request
    (request as any).project = project;
    (request as any).apiKey = apiKeyRecord;
    (request as any).auth = {
      projectId: project.id,
      apiKeyId: apiKeyRecord.id,
      environment: project.environment,
    };
  } catch (error) {
    request.log.error({ error }, 'Authentication error');

    return reply.status(500).send({
      success: false,
      error: {
        code: 'AUTH_ERROR',
        message: 'An error occurred during authentication.',
      },
      meta: {
        requestId: request.id,
        timestamp: new Date(),
      },
    });
  }
};

/**
 * Optional authentication middleware
 * Attaches project context if API key is present, but doesn't require it
 */
export const optionalAuthMiddleware = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  try {
    // Extract API key
    const apiKey = extractApiKey(request);

    if (apiKey) {
      // Validate API key
      const validationResult = await apiKeyService.validateApiKey(apiKey);

      if (validationResult) {
        const { project, apiKey: apiKeyRecord } = validationResult;

        // Attach to request
        (request as any).project = project;
        (request as any).apiKey = apiKeyRecord;
        (request as any).auth = {
          projectId: project.id,
          apiKeyId: apiKeyRecord.id,
          environment: project.environment,
        };
      }
    }
  } catch (error) {
    request.log.error({ error }, 'Optional authentication error');
    // Continue even if auth fails
  }
};

/**
 * Require specific environment
 * Use after auth middleware to restrict to test/live environment
 */
export function requireEnvironment(environment: 'test' | 'live') {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const project = (request as any).project;

    if (!project) {
      return reply.status(401).send({
        success: false,
        error: {
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Authentication required.',
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
        },
      });
    }

    if (project.environment !== environment) {
      return reply.status(403).send({
        success: false,
        error: {
          code: 'ENVIRONMENT_MISMATCH',
          message: `This endpoint is only available in ${environment} environment.`,
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
        },
      });
    }
  };
}

/**
 * Require specific project status
 */
export function requireProjectStatus(...allowedStatuses: string[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const project = (request as any).project;

    if (!project) {
      return reply.status(401).send({
        success: false,
        error: {
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Authentication required.',
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
        },
      });
    }

    if (!allowedStatuses.includes(project.status)) {
      return reply.status(403).send({
        success: false,
        error: {
          code: 'PROJECT_STATUS_NOT_ALLOWED',
          message: `Project status must be one of: ${allowedStatuses.join(', ')}`,
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
        },
      });
    }
  };
}

/**
 * Admin authentication middleware for Fastify
 * Checks for admin API key or special admin token
 */
export const adminAuthMiddleware = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  try {
    // Check for admin token in header
    const adminToken = request.headers['x-admin-token'];

    if (!adminToken) {
      return reply.status(401).send({
        success: false,
        error: {
          code: 'MISSING_ADMIN_TOKEN',
          message: 'Admin token is required.',
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
        },
      });
    }

    // Validate admin token (in production, check against env var or database)
    const validAdminToken = process.env.ADMIN_TOKEN || 'admin-secret-token-change-in-production';

    if (adminToken !== validAdminToken) {
      return reply.status(401).send({
        success: false,
        error: {
          code: 'INVALID_ADMIN_TOKEN',
          message: 'Invalid admin token.',
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
        },
      });
    }

    // Mark as admin request
    (request as any).isAdmin = true;
  } catch (error) {
    request.log.error({ error }, 'Admin authentication error');

    return reply.status(500).send({
      success: false,
      error: {
        code: 'AUTH_ERROR',
        message: 'An error occurred during authentication.',
      },
      meta: {
        requestId: request.id,
        timestamp: new Date(),
      },
    });
  }
};
