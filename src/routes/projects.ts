/**
 * Project Management Routes
 * Internal admin endpoints for project and API key management
 * NOTE: This file is legacy Express code and should be migrated to Fastify
 * @ts-nocheck - Legacy Express code, will be migrated to Fastify
 */

import { Router, Request, Response } from 'express';
import { projectRepository, apiKeyRepository } from '../utils/database';
import { apiKeyService } from '../services/api-keys';
import { adminAuthMiddleware } from '../middleware/auth';
import {
  createProjectSchema,
  updateProjectSchema,
  createApiKeySchema,
  projectQuerySchema,
  apiKeyQuerySchema,
} from '../validators/auth';

const router = Router();

/**
 * Generate a unique request ID
 */
function generateRequestId(): string {
  return `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Apply admin authentication to all routes
 */
router.use(adminAuthMiddleware);

/**
 * POST /admin/projects
 * Create a new project
 */
router.post('/projects', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();

    // Validate request body
    const validationResult = createProjectSchema.safeParse(req.body);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: validationResult.error.errors.map(err => ({
            field: err.path.join('.'),
            message: err.message,
          })),
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    const data = validationResult.data;

    // Check if project with same name exists for this user
    const existingProjects = await projectRepository.find({
      userId: data.userId,
    });

    const duplicateName = existingProjects.find(p => p.name === data.name);
    if (duplicateName) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_PROJECT_NAME',
          message: 'A project with this name already exists for this user.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Create project
    const project = await projectRepository.create({
      name: data.name,
      userId: data.userId,
      environment: data.environment,
      status: 'active',
      webhookUrl: data.webhookUrl,
    });

    // Generate initial API key
    const { apiKey, plaintextKey } = await apiKeyService.createApiKey(
      project.id,
      'Default API Key'
    );

    return res.status(201).json({
      success: true,
      data: {
        project,
        apiKey: {
          id: apiKey.id,
          name: apiKey.name,
          keyPrefix: apiKey.keyPrefix,
          lastFour: apiKey.lastFour,
          plaintextKey, // Only shown once at creation
          status: apiKey.status,
          createdAt: apiKey.createdAt,
        },
      },
      meta: {
        requestId,
        timestamp: new Date(),
        warning: 'Save the API key securely. It will not be shown again.',
      },
    });
  } catch (error) {
    console.error('Error creating project:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while creating the project.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * GET /admin/projects/:id
 * Get project details
 */
router.get('/projects/:id', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id } = req.params;

    const project = await projectRepository.findById(id);

    if (!project) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Get API keys count
    const apiKeys = await apiKeyRepository.findByProjectId(id);
    const activeKeysCount = apiKeys.filter(k => k.status === 'active').length;

    return res.json({
      success: true,
      data: {
        ...project,
        stats: {
          totalApiKeys: apiKeys.length,
          activeApiKeys: activeKeysCount,
        },
      },
      meta: {
        requestId,
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error('Error fetching project:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while fetching the project.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * GET /admin/projects
 * List projects with optional filters
 */
router.get('/projects', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();

    // Validate query parameters
    const validationResult = projectQuerySchema.safeParse(req.query);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid query parameters',
          details: validationResult.error.errors.map(err => ({
            field: err.path.join('.'),
            message: err.message,
          })),
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    const { userId, status, environment, limit, offset } = validationResult.data;

    // Fetch projects
    let projects = await projectRepository.find({
      userId,
      status,
      environment,
    });

    // Sort by creation date (newest first)
    projects.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    // Apply pagination
    const total = projects.length;
    const paginatedProjects = projects.slice(offset, offset + limit);

    // Get API key counts for each project
    const projectsWithStats = await Promise.all(
      paginatedProjects.map(async (project) => {
        const apiKeys = await apiKeyRepository.findByProjectId(project.id);
        return {
          ...project,
          stats: {
            totalApiKeys: apiKeys.length,
            activeApiKeys: apiKeys.filter(k => k.status === 'active').length,
          },
        };
      })
    );

    return res.json({
      success: true,
      data: projectsWithStats,
      meta: {
        requestId,
        timestamp: new Date(),
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + limit < total,
        },
      },
    });
  } catch (error) {
    console.error('Error listing projects:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while listing projects.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * PATCH /admin/projects/:id
 * Update project details
 */
router.patch('/projects/:id', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id } = req.params;

    // Validate request body
    const validationResult = updateProjectSchema.safeParse(req.body);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: validationResult.error.errors.map(err => ({
            field: err.path.join('.'),
            message: err.message,
          })),
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Check if project exists
    const existingProject = await projectRepository.findById(id);
    if (!existingProject) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Update project
    // Filter out null values for webhookUrl as the type doesn't allow null
    const { webhookUrl, ...updateData } = validationResult.data;
    const cleanUpdateData = webhookUrl === null ? updateData : { webhookUrl, ...updateData };
    const updatedProject = await projectRepository.update(id, cleanUpdateData);

    return res.json({
      success: true,
      data: updatedProject,
      meta: {
        requestId,
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error('Error updating project:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while updating the project.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * DELETE /admin/projects/:id
 * Delete a project (soft delete)
 */
router.delete('/projects/:id', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id } = req.params;

    // Check if project exists
    const existingProject = await projectRepository.findById(id);
    if (!existingProject) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Delete project
    await projectRepository.delete(id);

    return res.json({
      success: true,
      data: {
        message: 'Project deleted successfully.',
      },
      meta: {
        requestId,
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error('Error deleting project:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while deleting the project.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * POST /admin/projects/:id/keys
 * Generate a new API key for a project
 */
router.post('/projects/:id/keys', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id } = req.params;

    // Validate request body
    const validationResult = createApiKeySchema.safeParse(req.body);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: validationResult.error.errors.map(err => ({
            field: err.path.join('.'),
            message: err.message,
          })),
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Check if project exists
    const project = await projectRepository.findById(id);
    if (!project) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Check project status
    if (project.status === 'deleted') {
      return res.status(400).json({
        success: false,
        error: {
          code: 'PROJECT_DELETED',
          message: 'Cannot create API keys for deleted projects.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Check maximum number of API keys (limit: 100 per project)
    const activeKeysCount = await apiKeyService.countActiveApiKeys(id);
    if (activeKeysCount >= 100) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'MAX_API_KEYS_REACHED',
          message: 'Maximum number of API keys reached (100). Revoke old keys to create new ones.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Create API key
    const { apiKey, plaintextKey } = await apiKeyService.createApiKey(
      id,
      validationResult.data.name,
      {
        expiresAt: validationResult.data.expiresAt,
      }
    );

    return res.status(201).json({
      success: true,
      data: {
        id: apiKey.id,
        name: apiKey.name,
        keyPrefix: apiKey.keyPrefix,
        lastFour: apiKey.lastFour,
        plaintextKey, // Only shown once at creation
        status: apiKey.status,
        expiresAt: apiKey.expiresAt,
        createdAt: apiKey.createdAt,
      },
      meta: {
        requestId,
        timestamp: new Date(),
        warning: 'Save the API key securely. It will not be shown again.',
      },
    });
  } catch (error) {
    console.error('Error creating API key:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while creating the API key.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * GET /admin/projects/:id/keys
 * List all API keys for a project
 */
router.get('/projects/:id/keys', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id } = req.params;

    // Validate query parameters
    const validationResult = apiKeyQuerySchema.safeParse(req.query);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid query parameters',
          details: validationResult.error.errors.map(err => ({
            field: err.path.join('.'),
            message: err.message,
          })),
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    const { status, limit, offset } = validationResult.data;

    // Check if project exists
    const project = await projectRepository.findById(id);
    if (!project) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Fetch API keys
    let apiKeys = await apiKeyRepository.findByProjectId(id);

    // Filter by status
    if (status) {
      apiKeys = apiKeys.filter(key => key.status === status);
    }

    // Sort by creation date (newest first)
    apiKeys.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    // Apply pagination
    const total = apiKeys.length;
    const paginatedKeys = apiKeys.slice(offset, offset + limit);

    // Return keys without the hash
    const sanitizedKeys = paginatedKeys.map(key => ({
      id: key.id,
      name: key.name,
      keyPrefix: key.keyPrefix,
      lastFour: key.lastFour,
      status: key.status,
      expiresAt: key.expiresAt,
      lastUsedAt: key.lastUsedAt,
      createdAt: key.createdAt,
      updatedAt: key.updatedAt,
    }));

    return res.json({
      success: true,
      data: sanitizedKeys,
      meta: {
        requestId,
        timestamp: new Date(),
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + limit < total,
        },
      },
    });
  } catch (error) {
    console.error('Error listing API keys:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while listing API keys.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * GET /admin/projects/:id/keys/:keyId
 * Get details of a specific API key
 */
router.get('/projects/:id/keys/:keyId', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id, keyId } = req.params;

    // Check if project exists
    const project = await projectRepository.findById(id);
    if (!project) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Fetch API key
    const apiKey = await apiKeyRepository.findById(keyId);

    if (!apiKey || apiKey.projectId !== id) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'API_KEY_NOT_FOUND',
          message: 'API key not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Return key without the hash
    return res.json({
      success: true,
      data: {
        id: apiKey.id,
        name: apiKey.name,
        keyPrefix: apiKey.keyPrefix,
        lastFour: apiKey.lastFour,
        status: apiKey.status,
        expiresAt: apiKey.expiresAt,
        lastUsedAt: apiKey.lastUsedAt,
        createdAt: apiKey.createdAt,
        updatedAt: apiKey.updatedAt,
      },
      meta: {
        requestId,
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error('Error fetching API key:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while fetching the API key.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * PATCH /admin/projects/:id/keys/:keyId
 * Update an API key
 */
router.patch('/projects/:id/keys/:keyId', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id, keyId } = req.params;

    // Validate request body
    const validationResult = createApiKeySchema.partial().safeParse(req.body);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: validationResult.error.errors.map(err => ({
            field: err.path.join('.'),
            message: err.message,
          })),
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Check if project exists
    const project = await projectRepository.findById(id);
    if (!project) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Fetch API key
    const apiKey = await apiKeyRepository.findById(keyId);

    if (!apiKey || apiKey.projectId !== id) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'API_KEY_NOT_FOUND',
          message: 'API key not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Update API key
    const updatedApiKey = await apiKeyService.updateApiKey(keyId, validationResult.data);

    if (!updatedApiKey) {
      return res.status(500).json({
        success: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Failed to update API key.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Return updated key without the hash
    return res.json({
      success: true,
      data: {
        id: updatedApiKey.id,
        name: updatedApiKey.name,
        keyPrefix: updatedApiKey.keyPrefix,
        lastFour: updatedApiKey.lastFour,
        status: updatedApiKey.status,
        expiresAt: updatedApiKey.expiresAt,
        lastUsedAt: updatedApiKey.lastUsedAt,
        createdAt: updatedApiKey.createdAt,
        updatedAt: updatedApiKey.updatedAt,
      },
      meta: {
        requestId,
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error('Error updating API key:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while updating the API key.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * DELETE /admin/projects/:id/keys/:keyId
 * Revoke (delete) an API key
 */
router.delete('/projects/:id/keys/:keyId', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id, keyId } = req.params;

    // Check if project exists
    const project = await projectRepository.findById(id);
    if (!project) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Fetch API key
    const apiKey = await apiKeyRepository.findById(keyId);

    if (!apiKey || apiKey.projectId !== id) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'API_KEY_NOT_FOUND',
          message: 'API key not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Delete API key
    await apiKeyService.deleteApiKey(keyId);

    return res.json({
      success: true,
      data: {
        message: 'API key revoked successfully.',
      },
      meta: {
        requestId,
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error('Error revoking API key:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while revoking the API key.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

/**
 * POST /admin/projects/:id/keys/:keyId/revoke
 * Revoke an API key (alternative endpoint that sets status to revoked)
 */
router.post('/projects/:id/keys/:keyId/revoke', async (req: Request, res: Response) => {
  try {
    const requestId = generateRequestId();
    const { id, keyId } = req.params;

    // Check if project exists
    const project = await projectRepository.findById(id);
    if (!project) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Fetch API key
    const apiKey = await apiKeyRepository.findById(keyId);

    if (!apiKey || apiKey.projectId !== id) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'API_KEY_NOT_FOUND',
          message: 'API key not found.',
        },
        meta: {
          requestId,
          timestamp: new Date(),
        },
      });
    }

    // Revoke API key
    await apiKeyService.revokeApiKey(keyId);

    return res.json({
      success: true,
      data: {
        message: 'API key revoked successfully.',
      },
      meta: {
        requestId,
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error('Error revoking API key:', error);

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An error occurred while revoking the API key.',
      },
      meta: {
        requestId: req.id || 'unknown',
        timestamp: new Date(),
      },
    });
  }
});

export default router;
