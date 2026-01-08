/**
 * Type definitions for LemonPay microservice
 */

export interface Project {
  id: string;
  name: string;
  userId: string;
  environment: 'test' | 'live';
  status: 'active' | 'suspended' | 'deleted';
  webhookUrl?: string;
  webhookSecret?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApiKey {
  id: string;
  projectId: string;
  name: string;
  keyPrefix: string; // lp_live_ or lp_test_
  keyHash: string; // SHA-256 hash
  lastFour?: string; // Last 4 characters for identification
  status: 'active' | 'revoked' | 'expired';
  expiresAt?: Date;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthenticatedRequest {
  project: Project;
  apiKey: ApiKey;
}

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  reset: Date;
}

export interface Database {
  projects: Map<string, Project>;
  apiKeys: Map<string, ApiKey>;
  keyHashToId: Map<string, string>; // Maps key hash to API key ID
}

export interface RedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options?: { EX?: number }): Promise<void>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

export interface ApiKeyOptions {
  expiresAt?: Date;
  name?: string;
}

export interface CreateProjectDto {
  name: string;
  userId: string;
  environment: 'test' | 'live';
  webhookUrl?: string;
}

export interface CreateApiKeyDto {
  name: string;
  expiresAt?: Date;
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: Date;
}

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: any;
  };
  meta?: {
    requestId: string;
    timestamp: Date;
  };
}
