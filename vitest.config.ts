import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'src/__tests__/**/*.test.ts', // Unit tests
      'src/**/*.spec.ts', // Spec tests
      'tests/unit/**/*.spec.ts', // Unit spec tests
      'tests/integration/**/*.test.ts', // Integration tests
    ],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
    ],
    env: {
      NODE_ENV: 'test',
      USE_MOCK_SERVICES: 'true',
      PORT: '3000',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/lemonpay_test',
      SUPABASE_URL: 'http://localhost:54321',
      SUPABASE_ANON_KEY: 'test-anon-key-placeholder',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-placeholder',
      REDIS_URL: 'redis://localhost:6379',
      LS_API_KEY: 'test-ls-api-key',
      LS_WEBHOOK_SECRET: 'test-webhook-secret',
      LS_STORE_ID: '12345',
      RESEND_API_KEY: 're_test_api_key',
      DEFAULT_FROM_EMAIL: 'test@example.com',
      ADMIN_API_KEY: 'test-admin-api-key',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'dist/**', 'node_modules/**', 'tests/**'],
    },
    // Setup files to run before tests
    setupFiles: [],
  },
});
