# Development Guide - LemonPay Microservice Phase 3

## Getting Started

### Prerequisites
- Node.js 20+
- npm or yarn
- Redis (optional, uses mock in development)

### Installation

```bash
# Install dependencies
npm install

# Copy environment variables
cp .env.example .env

# Start development server
npm run dev
```

The server will start on `http://localhost:3000`

## Project Structure

```
lemon-squeezy-microservice/
├── src/
│   ├── index.ts                 # Main application entry point
│   ├── types/                   # TypeScript type definitions
│   │   └── index.ts
│   ├── validators/              # Zod validation schemas
│   │   └── auth.ts
│   ├── services/                # Business logic
│   │   └── api-keys.ts          # API key service
│   ├── middleware/              # Express middleware
│   │   ├── auth.ts              # Authentication middleware
│   │   └── rate-limit.ts        # Rate limiting middleware
│   ├── routes/                  # API routes
│   │   └── projects.ts          # Admin project routes
│   └── utils/                   # Utility functions
│       ├── crypto.ts            # Cryptographic utilities
│       ├── database.ts          # In-memory database
│       └── redis.ts             # Redis client (mock)
├── package.json
├── tsconfig.json
├── test-api.sh                  # API test script
└── README.md
```

## API Testing

### Automated Testing

Run the test script:

```bash
./test-api.sh
```

This will test:
1. Health check
2. Project creation
3. Project retrieval
4. Project listing
5. API key validation
6. Protected route access
7. Error handling
8. Rate limiting

### Manual Testing with cURL

#### Create a Project

```bash
curl -X POST http://localhost:3000/admin/projects \
  -H "X-Admin-Token: admin-secret-token-change-in-production" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My Test Project",
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "environment": "test",
    "webhookUrl": "https://example.com/webhook"
  }'
```

#### Test API Key Authentication

```bash
# Extract the API key from the project creation response
API_KEY="lp_test_..."

curl -X POST http://localhost:3000/auth/validate \
  -H "X-API-Key: $API_KEY"
```

#### Access Protected Route

```bash
curl -X GET http://localhost:3000/api/protected \
  -H "X-API-Key: $API_KEY"
```

#### Test Rate Limiting

Send many requests quickly:

```bash
for i in {1..150}; do
  curl -X GET http://localhost:3000/api/protected \
    -H "X-API-Key: $API_KEY" &
done
wait
```

You should see a 429 status after 100 requests.

### Manual Testing with HTTP Client

#### Using VS Code REST Client

Create a file `api-tests.http`:

```http
### Health Check
GET http://localhost:3000/health

### Create Project
POST http://localhost:3000/admin/projects
X-Admin-Token: admin-secret-token-change-in-production
Content-Type: application/json

{
  "name": "Test Project",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "environment": "test"
}

### Validate API Key
POST http://localhost:3000/auth/validate
X-API-Key: lp_test_{{your_api_key_here}}

### Protected Route
GET http://localhost:3000/api/protected
X-API-Key: lp_test_{{your_api_key_here}}
```

## Development Workflow

### Adding a New Endpoint

1. Define types in `src/types/index.ts`
2. Create validators in `src/validators/auth.ts`
3. Implement service logic in `src/services/api-keys.ts`
4. Add routes in `src/routes/projects.ts`
5. Test with cURL or test script

### Adding New Validation

Create a Zod schema in `src/validators/auth.ts`:

```typescript
import { z } from 'zod';

export const mySchema = z.object({
  field1: z.string().min(1),
  field2: z.number().positive(),
});

export type MyInput = z.infer<typeof mySchema>;
```

Use in routes:

```typescript
const validationResult = mySchema.safeParse(req.body);
if (!validationResult.success) {
  return res.status(400).json({
    success: false,
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Invalid request body',
      details: validationResult.error.errors,
    },
  });
}
```

### Custom Rate Limiting

Create custom rate limit middleware:

```typescript
import { createCustomRateLimitMiddleware } from './middleware/rate-limit';

const customRateLimit = createCustomRateLimitMiddleware({
  windowMs: 60000,  // 1 minute
  maxRequests: 50,  // 50 requests
});

app.use('/api/my-endpoint', customRateLimit);
```

## Code Style

### TypeScript

- Use strict mode
- Define all types explicitly
- Use interfaces for public APIs
- Use type aliases for unions/intersections

### Error Handling

```typescript
try {
  // Operation
} catch (error) {
  console.error('Operation failed:', error);
  
  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An error occurred',
    },
    meta: {
      requestId: req.id,
      timestamp: new Date(),
    },
  });
}
```

### Response Format

Success:
```typescript
return res.json({
  success: true,
  data: { /* response data */ },
  meta: {
    requestId: req.id,
    timestamp: new Date(),
  },
});
```

Error:
```typescript
return res.status(statusCode).json({
  success: false,
  error: {
    code: 'ERROR_CODE',
    message: 'Human-readable message',
  },
  meta: {
    requestId: req.id,
    timestamp: new Date(),
  },
});
```

## Debugging

### Enable Logging

The server logs all requests:

```
GET /health 200 - 15ms
POST /admin/projects 201 - 45ms
GET /api/protected 200 - 12ms
```

### Database Inspection

Access the in-memory database:

```typescript
import { getDatabase } from './utils/database';

const db = getDatabase();
console.log('Projects:', Array.from(db.projects.values()));
console.log('API Keys:', Array.from(db.apiKeys.values()));
```

### Redis Rate Limit Inspection

Check rate limit status:

```bash
redis-cli
> KEYS ratelimit:*
> GET ratelimit:key_id:1234567890
```

## Testing

### Unit Tests

Create test files in `src/__tests__/`:

```typescript
import { describe, it, expect } from 'vitest';
import { apiKeyService } from '../services/api-keys';

describe('ApiKeyService', () => {
  it('should generate API key', () => {
    const key = apiKeyService.generateApiKey('test');
    expect(key).toMatch(/^lp_test_/);
  });
});
```

Run tests:

```bash
npm test
```

### Integration Tests

Use the provided test script:

```bash
./test-api.sh
```

## Deployment

### Build

```bash
npm run build
```

### Production

```bash
NODE_ENV=production npm start
```

### Docker

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
```

## Troubleshooting

### Port Already in Use

```bash
lsof -ti:3000 | xargs kill -9
```

### Module Not Found

```bash
rm -rf node_modules package-lock.json
npm install
```

### TypeScript Errors

```bash
npm run build
# Check for errors in output
```

## Best Practices

1. **Always validate input** with Zod schemas
2. **Never log sensitive data** (API keys, tokens)
3. **Use environment variables** for configuration
4. **Handle errors gracefully** with proper status codes
5. **Include request IDs** for tracing
6. **Add rate limiting** to all public endpoints
7. **Hash secrets** before storing
8. **Use TypeScript strict mode**
9. **Write tests** for new features
10. **Document changes** in code and README

## Resources

- [Express.js Documentation](https://expressjs.com/)
- [Zod Documentation](https://zod.dev/)
- [TypeScript Documentation](https://www.typescriptlang.org/)
- [Redis Documentation](https://redis.io/docs/)
