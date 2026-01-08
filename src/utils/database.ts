/**
 * In-memory database implementation for development
 * In production, this would be replaced with PostgreSQL or similar
 */

import { Project, ApiKey, Database } from '../types';

/**
 * In-memory database singleton
 */
class InMemoryDatabase implements Database {
  private static instance: InMemoryDatabase;

  public projects: Map<string, Project>;
  public apiKeys: Map<string, ApiKey>;
  public keyHashToId: Map<string, string>;

  private constructor() {
    this.projects = new Map();
    this.apiKeys = new Map();
    this.keyHashToId = new Map();
  }

  public static getInstance(): InMemoryDatabase {
    if (!InMemoryDatabase.instance) {
      InMemoryDatabase.instance = new InMemoryDatabase();
      // Auto-seed for development/testing
      InMemoryDatabase.instance.seed();
    }
    return InMemoryDatabase.instance;
  }

  /**
   * Clear all data (useful for testing)
   */
  public clear(): void {
    this.projects.clear();
    this.apiKeys.clear();
    this.keyHashToId.clear();
  }

  /**
   * Seed with sample data
   */
  public seed(): void {
    // Create a test project
    const testProject: Project = {
      id: 'proj_test_001',
      name: 'Test Project',
      userId: 'user_001',
      environment: 'test',
      status: 'active',
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    };

    this.projects.set(testProject.id, testProject);

    // Create a test API key
    // The plaintext key is: lp_test_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
    // SHA-256 hash of this key
    const testApiKeyHash = 'e1f9a9b9e1ac7ad5fccc1a720d6cac7e8b9beaac8b2405f2d15663a832f6322e';
    const testApiKey: ApiKey = {
      id: 'key_test_001',
      projectId: 'proj_test_001',
      name: 'Test API Key',
      keyPrefix: 'lp_test_',
      keyHash: testApiKeyHash,
      lastFour: 'aaaa',
      status: 'active',
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    };

    this.apiKeys.set(testApiKey.id, testApiKey);
    this.keyHashToId.set(testApiKeyHash, testApiKey.id);

    console.log('Database seeded with sample data');
  }
}

/**
 * Get the database instance
 */
export function getDatabase(): InMemoryDatabase {
  return InMemoryDatabase.getInstance();
}

/**
 * Project database operations
 */
export class ProjectRepository {
  private db: InMemoryDatabase;

  constructor() {
    this.db = getDatabase();
  }

  /**
   * Create a new project
   */
  async create(projectData: Omit<Project, 'id' | 'createdAt' | 'updatedAt'>): Promise<Project> {
    const project: Project = {
      ...projectData,
      id: `proj_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    this.db.projects.set(project.id, project);
    return project;
  }

  /**
   * Find a project by ID
   */
  async findById(id: string): Promise<Project | null> {
    return this.db.projects.get(id) || null;
  }

  /**
   * Find projects by user ID
   */
  async findByUserId(userId: string): Promise<Project[]> {
    return Array.from(this.db.projects.values()).filter(
      project => project.userId === userId
    );
  }

  /**
   * Find projects by criteria
   */
  async find(criteria: {
    userId?: string;
    status?: Project['status'];
    environment?: Project['environment'];
  }): Promise<Project[]> {
    let projects = Array.from(this.db.projects.values());

    if (criteria.userId) {
      projects = projects.filter(p => p.userId === criteria.userId);
    }

    if (criteria.status) {
      projects = projects.filter(p => p.status === criteria.status);
    }

    if (criteria.environment) {
      projects = projects.filter(p => p.environment === criteria.environment);
    }

    return projects;
  }

  /**
   * Update a project
   */
  async update(id: string, updates: Partial<Omit<Project, 'id' | 'createdAt'>>): Promise<Project | null> {
    const project = this.db.projects.get(id);
    if (!project) {
      return null;
    }

    const updatedProject: Project = {
      ...project,
      ...updates,
      updatedAt: new Date(),
    };

    this.db.projects.set(id, updatedProject);
    return updatedProject;
  }

  /**
   * Delete a project (soft delete by setting status to deleted)
   */
  async delete(id: string): Promise<boolean> {
    const project = this.db.projects.get(id);
    if (!project) {
      return false;
    }

    project.status = 'deleted';
    project.updatedAt = new Date();
    return true;
  }
}

/**
 * API Key database operations
 */
export class ApiKeyRepository {
  private db: InMemoryDatabase;

  constructor() {
    this.db = getDatabase();
  }

  /**
   * Create a new API key
   */
  async create(apiKeyData: Omit<ApiKey, 'id' | 'createdAt' | 'updatedAt'>): Promise<ApiKey> {
    const apiKey: ApiKey = {
      ...apiKeyData,
      id: `key_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    this.db.apiKeys.set(apiKey.id, apiKey);
    this.db.keyHashToId.set(apiKey.keyHash, apiKey.id);

    return apiKey;
  }

  /**
   * Find an API key by ID
   */
  async findById(id: string): Promise<ApiKey | null> {
    return this.db.apiKeys.get(id) || null;
  }

  /**
   * Find an API key by its hash
   */
  async findByHash(keyHash: string): Promise<ApiKey | null> {
    const keyId = this.db.keyHashToId.get(keyHash);
    if (!keyId) {
      return null;
    }
    return this.db.apiKeys.get(keyId) || null;
  }

  /**
   * Find all API keys for a project
   */
  async findByProjectId(projectId: string): Promise<ApiKey[]> {
    return Array.from(this.db.apiKeys.values()).filter(
      apiKey => apiKey.projectId === projectId
    );
  }

  /**
   * Update an API key
   */
  async update(id: string, updates: Partial<Omit<ApiKey, 'id' | 'createdAt' | 'keyHash'>>): Promise<ApiKey | null> {
    const apiKey = this.db.apiKeys.get(id);
    if (!apiKey) {
      return null;
    }

    const updatedApiKey: ApiKey = {
      ...apiKey,
      ...updates,
      updatedAt: new Date(),
    };

    this.db.apiKeys.set(id, updatedApiKey);
    return updatedApiKey;
  }

  /**
   * Update the last used timestamp
   */
  async updateLastUsed(id: string): Promise<boolean> {
    const apiKey = this.db.apiKeys.get(id);
    if (!apiKey) {
      return false;
    }

    apiKey.lastUsedAt = new Date();
    apiKey.updatedAt = new Date();
    return true;
  }

  /**
   * Delete/revoke an API key
   */
  async delete(id: string): Promise<boolean> {
    const apiKey = this.db.apiKeys.get(id);
    if (!apiKey) {
      return false;
    }

    // Remove from hash index
    this.db.keyHashToId.delete(apiKey.keyHash);

    // Remove from main storage
    this.db.apiKeys.delete(id);
    return true;
  }

  /**
   * Count active API keys for a project
   */
  async countActiveByProjectId(projectId: string): Promise<number> {
    const apiKeys = await this.findByProjectId(projectId);
    return apiKeys.filter(key => key.status === 'active').length;
  }
}

// Export singleton instances
export const projectRepository = new ProjectRepository();
export const apiKeyRepository = new ApiKeyRepository();
