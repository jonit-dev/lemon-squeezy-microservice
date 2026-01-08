# Idempotency Middleware Usage Guide

## Overview

The idempotency middleware prevents duplicate request processing using idempotency keys, similar to Stripe's implementation. This is essential for operations that should not be executed multiple times, such as:

- Creating checkouts
- Processing payments
- Creating subscriptions
- Updating customer records

## How It Works

1. **Client includes an `Idempotency-Key` header** with their request
2. **Middleware checks if the key was already used** (scoped per project)
3. **If key exists and is valid (within 24h)**: Returns cached response immediately
4. **If key is new**: Processes request normally and caches the result

## Installation

The middleware is already included in the codebase at `/src/middleware/idempotency.ts`.

## Basic Usage

### 1. Apply Middleware to Routes

```typescript
import { idempotencyMiddleware } from './middleware/idempotency.js';
import { authMiddleware } from './middleware/auth.js';

// Apply idempotency after auth (requires authenticated project)
app.use('/api/checkouts', authMiddleware, idempotencyMiddleware());
app.use('/api/customers', authMiddleware, idempotencyMiddleware());
app.use('/api/subscriptions', authMiddleware, idempotencyMiddleware());
```

### 2. Cache Results in Route Handlers

```typescript
import { cacheRequestResult } from './middleware/idempotency.js';

export async function createCheckout(req: any, res: any) {
  // Process the request
  const checkout = await lemonSqueezy.createCheckout({
    variantId: req.body.variant_id,
    customerEmail: req.body.email,
  });

  // Cache the result if idempotency key was present
  await cacheRequestResult(req, 'checkout.created', checkout);

  return res.json(checkout);
}
```

## Advanced Usage

### Custom TTL (Time To Live)

```typescript
import { idempotencyMiddleware } from './middleware/idempotency.js';

// Cache for 1 hour instead of 24 hours
const shortLivedMiddleware = idempotencyMiddleware({
  ttlSeconds: 3600, // 1 hour
});

// Cache for 7 days
const longLivedMiddleware = idempotencyMiddleware({
  ttlSeconds: 604800, // 7 days
});
```

### Pre-configured Middleware Instances

```typescript
import {
  defaultIdempotencyMiddleware,      // 24 hours
  shortLivedIdempotencyMiddleware,    // 1 hour
  longLivedIdempotencyMiddleware,     // 7 days
} from './middleware/idempotency.js';

app.use('/api/temporary', shortLivedIdempotencyMiddleware);
app.use('/api/permanent', longLivedIdempotencyMiddleware);
```

### Specific HTTP Methods

```typescript
import { idempotencyMiddleware } from './middleware/idempotency.js';

// Only apply to POST and PUT (not PATCH or DELETE)
const selectiveMiddleware = idempotencyMiddleware({
  methods: ['POST', 'PUT'],
});

app.use('/api/resource', selectiveMiddleware);
```

### Custom Header Name

```typescript
import { idempotencyMiddleware } from './middleware/idempotency.js';

const customMiddleware = idempotencyMiddleware({
  headerName: 'X-Idempotency-Key',
});
```

## Client-Side Usage

Clients should generate a unique idempotency key for each request. Common approaches:

### Using UUID

```typescript
import { v4 as uuidv4 } from 'uuid';

const response = await fetch('/api/checkouts', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer YOUR_API_KEY',
    'Idempotency-Key': uuidv4(), // e.g., "550e8400-e29b-41d4-a716-446655440000"
  },
  body: JSON.stringify({
    variant_id: '12345',
    email: 'customer@example.com',
  }),
});
```

### Using Random String

```typescript
const generateKey = () => Math.random().toString(36).substring(2, 15);

const response = await fetch('/api/customers', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer YOUR_API_KEY',
    'Idempotency-Key': generateKey(), // e.g., "x5k2m9q7"
  },
  body: JSON.stringify({
    email: 'customer@example.com',
    name: 'John Doe',
  }),
});
```

### Retrying Failed Requests

```typescript
async function makeRequestWithRetry(url, options, idempotencyKey, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          ...options.headers,
          'Idempotency-Key': idempotencyKey,
        },
      });

      if (response.ok) {
        return await response.json();
      }

      // Don't retry client errors (4xx)
      if (response.status >= 400 && response.status < 500) {
        throw new Error(`Client error: ${response.status}`);
      }

      // Retry server errors (5xx)
      console.log(`Retry ${i + 1}/${maxRetries}`);
    } catch (error) {
      if (i === maxRetries - 1) throw error;
      // Wait before retrying with exponential backoff
      await new Promise(resolve => setTimeout(resolve, Math.pow(2, i) * 1000));
    }
  }
}

// Usage
const idempotencyKey = uuidv4();
const result = await makeRequestWithRetry('/api/checkouts', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer YOUR_API_KEY',
  },
  body: JSON.stringify({ variant_id: '12345' }),
}, idempotencyKey);
```

## Response Headers

When a cached response is returned, the middleware includes these headers:

```
Idempotency-Replayed: true
Idempotency-Key: <the-key-used>
```

## Error Responses

### Invalid Idempotency Key

```json
{
  "success": false,
  "error": {
    "code": "INVALID_IDEMPOTENCY_KEY",
    "message": "Idempotency-Key must be a string between 1 and 255 characters."
  },
  "meta": {
    "requestId": "req_1234567890_abc123",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

### Unauthorized (No Project Context)

```json
{
  "success": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Authentication required for idempotency."
  },
  "meta": {
    "requestId": "req_1234567890_abc123",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

## Key Scoping

Idempotency keys are **scoped per project** to prevent conflicts between different projects. The key format is:

```
{project_id}:{client_provided_key}
```

For example:
- Project ID: `proj_abc123`
- Client key: `my-unique-key`
- Stored as: `proj_abc123:my-unique-key`

This means the same idempotency key can be safely used by different projects without conflicts.

## TTL and Expiration

- **Default TTL**: 24 hours (86,400 seconds)
- **After expiration**: Keys can be reused
- **Cleanup**: Expired keys should be periodically cleaned via cron job

### Example Cron Job

```typescript
import { cleanupExpiredIdempotencyKeys } from './services/idempotency.js';

// Run daily cleanup
setInterval(async () => {
  const deleted = await cleanupExpiredIdempotencyKeys();
  console.log(`Cleaned up ${deleted} expired idempotency keys`);
}, 24 * 60 * 60 * 1000); // Every 24 hours
```

## Monitoring and Stats

```typescript
import { getIdempotencyStats } from './services/idempotency.js';

async function logIdempotencyStats() {
  const stats = await getIdempotencyStats();
  console.log({
    total: stats.total,
    active: stats.active,
    expired: stats.expired,
  });
}
```

## Best Practices

### 1. Always Use Idempotency for State-Changing Operations

```typescript
// ✅ Good - Idempotent
app.post('/api/checkouts', idempotencyMiddleware(), createCheckout);
app.post('/api/customers', idempotencyMiddleware(), createCustomer);
app.post('/api/subscriptions', idempotencyMiddleware(), createSubscription);

// ❌ Bad - Not idempotent (could create duplicates on retry)
app.post('/api/checkouts', createCheckout);
```

### 2. Generate Keys Client-Side

```typescript
// ✅ Good - Client generates key
const key = uuidv4();
const response = await fetch('/api/checkouts', {
  headers: { 'Idempotency-Key': key },
});

// ❌ Bad - Server generates key (defeats the purpose)
const response = await fetch('/api/checkouts');
```

### 3. Use Keys for Retry Logic

```typescript
// ✅ Good - Same key for retries
const key = uuidv4();
for (let i = 0; i < 3; i++) {
  try {
    return await fetch(url, {
      headers: { 'Idempotency-Key': key },
    });
  } catch (error) {
    if (i === 2) throw error;
  }
}

// ❌ Bad - Different key each retry (creates duplicates)
for (let i = 0; i < 3; i++) {
  await fetch(url, {
    headers: { 'Idempotency-Key': uuidv4() }, // New key each time!
  });
}
```

### 4. Cache Results Immediately After Success

```typescript
// ✅ Good - Cache after successful operation
export async function createCheckout(req: any, res: any) {
  try {
    const checkout = await createCheckoutInLemonSqueezy(req.body);
    await cacheRequestResult(req, 'checkout.created', checkout);
    return res.json(checkout);
  } catch (error) {
    // Don't cache errors
    throw error;
  }
}

// ❌ Bad - Cache before operation (not yet complete)
export async function createCheckout(req: any, res: any) {
  await cacheRequestResult(req, 'checkout.created', { pending: true });
  const checkout = await createCheckoutInLemonSqueezy(req.body);
  return res.json(checkout);
}
```

### 5. Use Appropriate TTL

```typescript
// Short-lived for volatile data
app.post('/api/quotes', idempotencyMiddleware({ ttlSeconds: 300 }), createQuote); // 5 minutes

// Standard for most operations
app.post('/api/checkouts', idempotencyMiddleware(), createCheckout); // 24 hours

// Long-lived for stable data
app.post('/api/customers', idempotencyMiddleware({ ttlSeconds: 604800 }), createCustomer); // 7 days
```

## Testing

### Test Idempotent Behavior

```typescript
import { idempotencyMiddleware } from './middleware/idempotency.js';
import request from 'supertest';

describe('Idempotency', () => {
  it('should return cached response on duplicate key', async () => {
    const key = 'test-key-' + Date.now();

    // First request
    const response1 = await request(app)
      .post('/api/checkouts')
      .set('Idempotency-Key', key)
      .send({ variant_id: '123' });

    expect(response1.status).toBe(200);
    expect(response1.headers['idempotency-replayed']).toBeUndefined();

    // Second request with same key
    const response2 = await request(app)
      .post('/api/checkouts')
      .set('Idempotency-Key', key)
      .send({ variant_id: '456' }); // Different data!

    expect(response2.status).toBe(200);
    expect(response2.headers['idempotency-replayed']).toBe('true');
    expect(response2.body).toEqual(response1.body); // Same response!
  });
});
```

## Integration Example

Complete example showing middleware setup and route handler:

```typescript
import { idempotencyMiddleware, cacheRequestResult } from './middleware/idempotency.js';
import { authMiddleware } from './middleware/auth.js';
import { Router } from 'express';

const router = Router();

// Apply middleware chain
router.use(authMiddleware, idempotencyMiddleware());

// Create checkout (idempotent)
router.post('/checkouts', async (req, res) => {
  try {
    // Create checkout in Lemon Squeezy
    const checkout = await lemonSqueezy.checkouts.create({
      variantId: req.body.variant_id,
      customerEmail: req.body.email,
      metadata: req.body.metadata,
    });

    // Cache the result
    await cacheRequestResult(req, 'checkout.created', {
      id: checkout.id,
      url: checkout.url,
      customer_email: checkout.data.attributes.user_email,
    });

    // Return success
    res.json({
      success: true,
      data: checkout,
    });
  } catch (error) {
    // Don't cache errors
    res.status(500).json({
      success: false,
      error: {
        code: 'CHECKOUT_CREATION_FAILED',
        message: error.message,
      },
    });
  }
});

// Create customer (idempotent)
router.post('/customers', async (req, res) => {
  try {
    const customer = await lemonSqueezy.customers.create({
      email: req.body.email,
      name: req.body.name,
    });

    await cacheRequestResult(req, 'customer.created', customer);

    res.json({
      success: true,
      data: customer,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: {
        code: 'CUSTOMER_CREATION_FAILED',
        message: error.message,
      },
    });
  }
});

export default router;
```

## Troubleshooting

### Issue: Cached Response Not Returned

**Possible causes:**
1. Different idempotency key used
2. Key expired (beyond TTL)
3. Different project ID (keys are scoped)
4. Middleware not applied to route

**Solution:**
```typescript
// Add logging to debug
import { logger } from './utils/logger.js';

logger.info({
  key: req.idempotencyKey,
  projectId: req.idempotencyProjectId,
  path: req.path,
}, 'Processing idempotent request');
```

### Issue: Old Cached Response Returned

**Possible cause:** Key hasn't expired yet

**Solution:** Wait for TTL or use shorter TTL
```typescript
const middleware = idempotencyMiddleware({ ttlSeconds: 3600 }); // 1 hour
```

### Issue: Memory Usage Growing

**Possible cause:** Expired keys not being cleaned up

**Solution:** Add cleanup job
```typescript
setInterval(() => {
  cleanupExpiredIdempotencyKeys();
}, 60 * 60 * 1000); // Every hour
```
