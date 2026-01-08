/**
 * Cryptographic utilities for API key management
 */

import { createHash, randomBytes } from 'crypto';

/**
 * Characters used for generating API keys
 */
const API_KEY_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * API key prefixes
 */
export const API_KEY_PREFIXES = {
  LIVE: 'lp_live_',
  TEST: 'lp_test_',
} as const;

/**
 * Length of the random part of the API key (excluding prefix)
 */
const API_KEY_RANDOM_LENGTH = 32;

/**
 * Generate a cryptographically secure random API key
 * @param environment - The environment (test or live)
 * @returns The generated API key
 */
export function generateApiKey(environment: 'test' | 'live' = 'test'): string {
  const prefix = environment === 'live' ? API_KEY_PREFIXES.LIVE : API_KEY_PREFIXES.TEST;

  // Generate cryptographically secure random bytes
  const randomBytesBuffer = randomBytes(API_KEY_RANDOM_LENGTH);

  // Convert to base64 and make it URL-safe
  let randomString = '';
  for (let i = 0; i < randomBytesBuffer.length; i++) {
    randomString += API_KEY_CHARS[randomBytesBuffer[i] % API_KEY_CHARS.length];
  }

  return `${prefix}${randomString}`;
}

/**
 * Hash an API key using SHA-256
 * @param key - The API key to hash
 * @returns The hexadecimal hash
 */
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/**
 * Verify an API key against a stored hash
 * @param key - The API key to verify
 * @param storedHash - The stored hash to compare against
 * @returns True if the key matches the hash
 */
export function verifyApiKey(key: string, storedHash: string): boolean {
  const keyHash = hashApiKey(key);
  return keyHash === storedHash;
}

/**
 * Get the last 4 characters of an API key for display purposes
 * @param key - The API key
 * @returns The last 4 characters (or entire key if shorter)
 */
export function getLastFour(key: string): string {
  if (key.length <= 4) {
    return key;
  }
  return key.slice(-4);
}

/**
 * Mask an API key for display (show prefix and last 4 characters)
 * @param key - The API key to mask
 * @returns The masked key (e.g., "lp_live_********************abcd")
 */
export function maskApiKey(key: string): string {
  const parts = key.split('_');
  if (parts.length >= 3) {
    const prefix = `${parts[0]}_${parts[1]}_`;
    const lastFour = getLastFour(key);
    const maskedLength = Math.max(16, key.length - prefix.length - 4);
    return `${prefix}${'*'.repeat(maskedLength)}${lastFour}`;
  }
  const lastFour = getLastFour(key);
  return `${'*'.repeat(Math.max(16, key.length - 4))}${lastFour}`;
}

/**
 * Extract the environment from an API key
 * @param key - The API key
 * @returns The environment or null if invalid
 */
export function extractEnvironmentFromKey(key: string): 'test' | 'live' | null {
  if (key.startsWith(API_KEY_PREFIXES.LIVE)) {
    return 'live';
  }
  if (key.startsWith(API_KEY_PREFIXES.TEST)) {
    return 'test';
  }
  return null;
}

/**
 * Validate the format of an API key
 * @param key - The API key to validate
 * @returns True if the format is valid
 */
export function isValidApiKeyFormat(key: string): boolean {
  // Must start with lp_live_ or lp_test_
  if (!key.startsWith(API_KEY_PREFIXES.LIVE) && !key.startsWith(API_KEY_PREFIXES.TEST)) {
    return false;
  }

  // Must be at least prefix + 32 characters
  const minLength = Math.max(
    API_KEY_PREFIXES.LIVE.length + 32,
    API_KEY_PREFIXES.TEST.length + 32
  );

  if (key.length < minLength) {
    return false;
  }

  // Must only contain valid characters after the prefix
  const parts = key.split('_');
  if (parts.length !== 3) {
    return false;
  }

  const randomPart = parts[2];
  if (!/^[A-Za-z0-9]+$/.test(randomPart)) {
    return false;
  }

  return true;
}

/**
 * Generate a unique ID
 * @returns A unique ID string
 */
export function generateId(): string {
  return `${Date.now()}-${randomBytes(8).toString('hex')}`;
}

/**
 * Validate if a date is expired
 * @param expiresAt - The expiration date
 * @returns True if expired
 */
export function isExpired(expiresAt?: Date): boolean {
  if (!expiresAt) {
    return false;
  }
  return expiresAt < new Date();
}
