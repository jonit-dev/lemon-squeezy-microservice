# PRD-005: Auto-Migrations & Tenant Setup

`Complexity: 4 -> MEDIUM mode`

---

## 1. Context

**Problem:** Tenants must manually run SQL migrations via `supabase db push` or `psql`, creating friction during onboarding and risk of schema drift in production.

**Files Analyzed:**
- `src/index.ts` - Application entry point, startup flow
- `src/db/client.ts` - Supabase client, mock mode logic
- `src/config/env.ts` - Environment validation, DATABASE_URL exists
- `supabase/migrations/*.sql` - 4 migration files, no runner
- `package.json` - No migration scripts

**Current Behavior:**
- Migrations are SQL files in `/supabase/migrations/` that must be run manually
- No migration tracking - re-running migrations causes errors
- No `yarn setup` or onboarding script exists
- `testDatabaseConnection()` exists but is not called on startup
- Mock mode (`USE_MOCK_SERVICES=true`) skips database entirely

---

## 2. Solution

**Approach:**
- Add `postgres-migrations` package for lightweight SQL migration running
- Create `src/db/migrate.ts` module that runs migrations on startup
- Call migrations in `startServer()` before `createApp()`
- Create `scripts/setup.ts` for interactive tenant onboarding
- Add `yarn setup` script to package.json

**Architecture Diagram:**

```mermaid
flowchart LR
    subgraph Startup
        A[startServer] --> B[initializeQueues]
        B --> C[runMigrations]
        C --> D[createApp]
        D --> E[listen]
    end

    subgraph Migration
        C --> F{Mock Mode?}
        F -->|Yes| G[Skip]
        F -->|No| H[Connect via DATABASE_URL]
        H --> I[Read /supabase/migrations/*.sql]
        I --> J[Apply pending to schema_migrations]
    end
```

**Key Decisions:**
- [x] Use `postgres-migrations` - lightweight, no Supabase CLI dependency
- [x] Skip migrations in mock mode (in-memory DB has no schema)
- [x] Fail startup on migration error (prevent running with wrong schema)
- [x] Use `DATABASE_URL` for direct PostgreSQL connection (not Supabase client)

**Data Changes:**
```sql
-- Created automatically by postgres-migrations
CREATE TABLE IF NOT EXISTS schema_migrations (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE,
    run_on TIMESTAMP NOT NULL DEFAULT NOW()
);
```

---

## 3. Sequence Flow

```mermaid
sequenceDiagram
    participant Main as index.ts
    participant Migrate as migrate.ts
    participant PG as PostgreSQL
    participant FS as FileSystem

    Main->>Migrate: runMigrations()
    alt Mock Mode
        Migrate-->>Main: Skip (return)
    else Production
        Migrate->>PG: Connect via DATABASE_URL
        Migrate->>FS: Read /supabase/migrations/*.sql
        Migrate->>PG: Check schema_migrations table
        loop For each pending migration
            Migrate->>PG: BEGIN
            Migrate->>PG: Execute SQL file
            Migrate->>PG: INSERT INTO schema_migrations
            Migrate->>PG: COMMIT
        end
        Migrate-->>Main: Success
    end
    Main->>Main: createApp()
```

---

## 4. Execution Phases

### Phase 1: Migration Runner Module - App runs migrations on startup

**Files (max 5):**
- `src/db/migrate.ts` - New migration runner module
- `src/index.ts` - Import and call `runMigrations()` in startup
- `package.json` - Add `postgres-migrations` and `pg` dependencies

**Implementation:**
- [ ] Create `src/db/migrate.ts` with `runMigrations()` function
- [ ] Use `postgres-migrations` to run SQL files from `/supabase/migrations/`
- [ ] Skip if `isMockMode()` returns true
- [ ] Log migration progress and results
- [ ] Throw error on failure (stops server startup)
- [ ] Import and call in `startServer()` after `initializeQueues()`, before `createApp()`
- [ ] Add dependencies: `yarn add postgres-migrations pg && yarn add -D @types/pg`

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `tests/unit/db/migrate.spec.ts` | `should skip migrations in mock mode` | No DB connection attempted |
| `tests/unit/db/migrate.spec.ts` | `should run pending migrations` | Migrations applied, logged |
| `tests/unit/db/migrate.spec.ts` | `should be idempotent` | Re-running skips applied migrations |

**User Verification:**
- Action: `docker-compose down -v && docker-compose up -d postgres redis && yarn dev`
- Expected: Logs show "Running database migrations..." then "Migrations completed successfully"

---

### Phase 2: Setup Script - Interactive tenant onboarding

**Files (max 5):**
- `scripts/setup.ts` - Interactive setup script
- `package.json` - Add `setup` script

**Implementation:**
- [ ] Create `scripts/setup.ts` that:
  1. Checks if `.env` exists, prompts to copy from `.env.example` if not
  2. Validates required environment variables
  3. Tests database connection
  4. Runs migrations via `runMigrations()`
  5. Prompts for project name (optional: create project + API key)
  6. Outputs success message with next steps
- [ ] Add to package.json: `"setup": "tsx scripts/setup.ts"`
- [ ] Handle errors gracefully with clear messages

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `tests/unit/scripts/setup.spec.ts` | `should validate env vars` | Missing vars reported clearly |
| `tests/unit/scripts/setup.spec.ts` | `should test db connection` | Connection failure handled |

**User Verification:**
- Action: `yarn setup`
- Expected: Interactive prompts, migrations run, success message displayed

---

## 5. Testing Requirements

| What | Required |
|------|----------|
| Test file path | Always |
| Test function name | Always |
| Key assertions | Always |
| Edge cases | Mock mode, missing env vars, DB connection failure, already-applied migrations |

**Test naming:** `should [expected behavior] when [condition]`

---

## 6. Acceptance Criteria

- [ ] All 2 phases complete
- [ ] All specified tests pass
- [ ] `yarn verify` passes (lint + types)
- [ ] Manual verification: Fresh DB auto-migrates on `yarn dev`
- [ ] Manual verification: `yarn setup` runs successfully
- [ ] Manual verification: Re-starting server doesn't re-run migrations (idempotent)
- [ ] Manual verification: Mock mode skips migrations

---

## 7. Gap Summary

| Feature | Current State | After Implementation |
|---------|--------------|---------------------|
| Migration running | Manual (supabase db push / psql) | Automatic on startup |
| Migration tracking | None | schema_migrations table |
| Tenant setup | Manual env + SQL | `yarn setup` interactive |
| Startup validation | None | DB connection verified |
