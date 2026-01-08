/**
 * API Key Service
 * Handles API key generation, validation, and management
 */

import { v4 as uuidv4 } from 'uuid';
import {
  generateApiKey,
  hashApiKey,
  verifyApiKey,
  getLastFour,
  isValidApiKeyFormat,
  extractEnvironmentFromKey,
  isExpired,
  generateId,
} from '../utils/crypto';
import { apiKeyRepository, projectRepository } from '../utils/database';
import type { Project, ApiKey, ApiKeyOptions } from '../types';

/**
 * API Key Service class
 */
export class ApiKeyService {
  /**
   * Generate a new API key
   * @param environment - The environment (test or live)
   * @returns The generated API key
   */
  generateApiKey(environment: 'test' | 'live' = 'test'): string {
    return generateApiKey(environment);
  }

  /**
   * Hash an API key for secure storage
   * @param key - The API key to hash
   * @returns The SHA-256 hash
   */
  hashApiKey(key: string): string {
    return hashApiKey(key);
  }

  /**
   * Verify an API key against a stored hash
   * @param key - The API key to verify
   * @param hash - The stored hash
   * @returns True if valid
   */
  verifyApiKey(key: string, hash: string): boolean {
    return verifyApiKey(key, hash);
  }

  /**
   * Create and store a new API key
   * @param projectId - The project ID
   * @param name - A name for the API key
   * @param options - Additional options
   * @returns The created API key record (not the actual key)
   */
  async createApiKey(
    projectId: string,
    name: string,
    options: ApiKeyOptions = {}
  ): Promise<{ apiKey: ApiKey; plaintextKey: string }> {
    // Verify project exists
    const project = await projectRepository.findById(projectId);
    if (!project) {
      throw new Error('Project not found');
    }

    // Generate the API key
    const plaintextKey = this.generateApiKey(project.environment);
    const keyHash = this.hashApiKey(plaintextKey);
    const keyPrefix = project.environment === 'live' ? 'lp_live_' : 'lp_test_';

    // Create the API key record
    const apiKey: Omit<ApiKey, 'id' | 'createdAt' | 'updatedAt'> = {
      projectId,
      name,
      keyPrefix,
      keyHash,
      lastFour: getLastFour(plaintextKey),
      status: 'active',
      expiresAt: options.expiresAt,
      lastUsedAt: undefined,
    };

    // Store in database
    const createdApiKey = await apiKeyRepository.create(apiKey);

    // Return both the record and the plaintext key
    // The plaintext key is only shown once at creation time
    return {
      apiKey: createdApiKey,
      plaintextKey,
    };
  }

  /**
   * Validate an API key and return the associated project
   * @param key - The API key to validate
   * @returns The project and API key if valid, null otherwise
   */
  async validateApiKey(key: string): Promise<{
    project: Project;
    apiKey: ApiKey;
  } | null> {
    // Check format
    if (!isValidApiKeyFormat(key)) {
      return null;
    }

    // Hash the key
    const keyHash = this.hashApiKey(key);

    // Find in database
    const apiKey = await apiKeyRepository.findByHash(keyHash);
    if (!apiKey) {
      return null;
    }

    // Check if revoked
    if (apiKey.status === 'revoked') {
      return null;
    }

    // Check if expired
    if (apiKey.expiresAt && isExpired(apiKey.expiresAt)) {
      // Mark as expired
      await apiKeyRepository.update(apiKey.id, { status: 'expired' });
      return null;
    }

    // Get the project
    const project = await projectRepository.findById(apiKey.projectId);
    if (!project) {
      return null;
    }

    // Check if project is suspended or deleted
    if (project.status === 'suspended' || project.status === 'deleted') {
      return null;
    }

    // Update last used timestamp asynchronously
    this.updateLastUsed(apiKey.id).catch(err => {
      console.error('Failed to update last used:', err);
    });

    return { project, apiKey };
  }

  /**
   * Update the last used timestamp for an API key
   * @param keyId - The API key ID
   */
  async updateLastUsed(keyId: string): Promise<void> {
    await apiKeyRepository.updateLastUsed(keyId);
  }

  /**
   * Get all API keys for a project
   * @param projectId - The project ID
   * @returns Array of API keys
   */
  async getApiKeysByProject(projectId: string): Promise<ApiKey[]> {
    return apiKeyRepository.findByProjectId(projectId);
  }

  /**
   * Get an API key by ID
   * @param keyId - The API key ID
   * @returns The API key or null
   */
  async getApiKeyById(keyId: string): Promise<ApiKey | null> {
    return apiKeyRepository.findById(keyId);
  }

  /**
   * Revoke an API key
   * @param keyId - The API key ID
   * @returns True if revoked
   */
  async revokeApiKey(keyId: string): Promise<boolean> {
    const result = await apiKeyRepository.update(keyId, { status: 'revoked' });
    return result !== null;
  }

  /**
   * Update an API key
   * @param keyId - The API key ID
   * @param updates - Fields to update
   * @returns The updated API key or null
   */
  async updateApiKey(
    keyId: string,
    updates: Partial<Pick<ApiKey, 'name' | 'status' | 'expiresAt'>>
  ): Promise<ApiKey | null> {
    return apiKeyRepository.update(keyId, updates);
  }

  /**
   * Delete an API key permanently
   * @param keyId - The API key ID
   * @returns True if deleted
   */
  async deleteApiKey(keyId: string): Promise<boolean> {
    return apiKeyRepository.delete(keyId);
  }

  /**
   * Count active API keys for a project
   * @param projectId - The project ID
   * @returns Number of active API keys
   */
  async countActiveApiKeys(projectId: string): Promise<number> {
    return apiKeyRepository.countActiveByProjectId(projectId);
  }
}

// Export singleton instance
export const apiKeyService = new ApiKeyService();
