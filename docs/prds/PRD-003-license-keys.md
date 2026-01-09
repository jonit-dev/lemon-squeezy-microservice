# PRD-003: License Key Management System

`Complexity: 6 -> MEDIUM mode`

---

## 1. Context

**Problem:** The microservice has no support for software license keys, which are essential for desktop applications, plugins, APIs with per-seat licensing, and downloadable software products.

**Files Analyzed:**
- `src/db/types.ts` - No license-related types
- `src/services/` - No license services
- Lemon Squeezy docs - License Keys API, License Key Instances, License API

**Current Behavior:**
- No license key storage or management
- No webhook handlers for `license_key_created` or `license_key_updated`
- No license validation endpoint for client applications
- No activation/deactivation tracking

**Use Cases:**
1. Desktop software requiring license activation
2. API keys with activation limits
3. Per-seat licensing for teams
4. Time-limited trial licenses

---

## 2. Solution

**Approach:**
- Store license keys locally for fast validation
- Sync license data from Lemon Squeezy via webhooks
- Provide validation endpoint for client applications
- Track activations/deactivations locally
- Support offline validation with cached license data

**Architecture Diagram:**

```mermaid
flowchart TB
    subgraph Client["Client Application"]
        App["Desktop/Plugin"]
    end

    subgraph MS["This Microservice"]
        LE["License Endpoints"]
        LS["License Service"]
        DB[(PostgreSQL)]
    end

    subgraph LSQ["Lemon Squeezy"]
        LSAPI["LS License API"]
        LSWH["LS Webhooks"]
    end

    App -->|"Validate license"| LE
    LE --> LS
    LS --> DB
    LS -.->|"Fallback validation"| LSAPI

    LSWH -->|"license_key_created\nlicense_key_updated"| LS
    LS -->|"Store/Update"| DB
```

**Key Decisions:**
- [x] Store license keys locally for sub-10ms validation
- [x] Support both online (LS API) and offline (local DB) validation
- [x] Track activation instances locally with device fingerprints
- [x] Cache validation results in Redis for high-traffic scenarios
- [x] Proxy activation/deactivation to LS API + local tracking

**Data Changes:**

```sql
-- License keys table
CREATE TABLE license_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    customer_id UUID REFERENCES customers(id),
    product_id UUID REFERENCES products(id),
    ls_license_key_id VARCHAR(255) NOT NULL,
    key VARCHAR(255) NOT NULL, -- Full license key
    key_short VARCHAR(20) NOT NULL, -- XXXX-XXXX format for display
    status VARCHAR(20) NOT NULL DEFAULT 'inactive', -- inactive, active, expired, disabled
    activation_limit INTEGER NOT NULL DEFAULT 1,
    activations_count INTEGER NOT NULL DEFAULT 0,
    expires_at TIMESTAMP WITH TIME ZONE,
    disabled BOOLEAN NOT NULL DEFAULT FALSE,
    ls_order_id VARCHAR(255),
    ls_order_item_id VARCHAR(255),
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(project_id, ls_license_key_id),
    UNIQUE(project_id, key)
);

-- License key instances (activations)
CREATE TABLE license_key_instances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    license_key_id UUID NOT NULL REFERENCES license_keys(id) ON DELETE CASCADE,
    ls_instance_id VARCHAR(255),
    instance_name VARCHAR(255) NOT NULL, -- Device/machine name
    identifier VARCHAR(255) NOT NULL, -- Machine fingerprint
    activated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    deactivated_at TIMESTAMP WITH TIME ZONE,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(license_key_id, identifier)
);

-- License validation logs (for analytics)
CREATE TABLE license_validation_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    license_key_id UUID REFERENCES license_keys(id),
    license_key_value VARCHAR(255) NOT NULL, -- For failed validations
    instance_id UUID REFERENCES license_key_instances(id),
    valid BOOLEAN NOT NULL,
    validation_method VARCHAR(20) NOT NULL, -- 'local', 'ls_api', 'cached'
    ip_address VARCHAR(45),
    user_agent TEXT,
    error_code VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_license_keys_key ON license_keys(project_id, key);
CREATE INDEX idx_license_keys_customer ON license_keys(project_id, customer_id);
CREATE INDEX idx_license_instances_key ON license_key_instances(license_key_id);
CREATE INDEX idx_license_validation_logs_key ON license_validation_logs(license_key_id, created_at DESC);
```

---

## 3. Sequence Flow

### License Validation Flow

```mermaid
sequenceDiagram
    participant App as Client App
    participant LE as License Endpoint
    participant LS as License Service
    participant Redis as Redis Cache
    participant DB as PostgreSQL
    participant LSAPI as LS API (Fallback)

    App->>LE: POST /licenses/validate {key, instance_name, identifier}
    LE->>LS: validateLicense(key, instance)
    LS->>Redis: GET license:{key_hash}

    alt Cache Hit (valid)
        Redis-->>LS: {valid: true, ...}
        LS-->>LE: Cached result
    else Cache Miss
        LS->>DB: SELECT * FROM license_keys WHERE key = ?
        alt Found Locally
            DB-->>LS: License data
            LS->>LS: Check status, expiry, activations
            LS->>DB: Log validation
            LS->>Redis: SET license:{key_hash} TTL 5min
            LS-->>LE: Validation result
        else Not Found
            LS->>LSAPI: POST /v1/licenses/validate
            LSAPI-->>LS: LS validation result
            LS->>DB: Log validation attempt
            LS-->>LE: LS result
        end
    end

    LE-->>App: {valid: bool, license_key: {...}, instance?: {...}}
```

---

## 4. Execution Phases

### Phase 1: Database Schema - Create license tables

**Files (max 5):**
- `src/supabase/migrations/005_license_keys.sql` - Create tables
- `src/db/types.ts` - Add license types

**Implementation:**
- [ ] Create license_keys table with all fields
- [ ] Create license_key_instances table
- [ ] Create license_validation_logs table
- [ ] Add appropriate indexes
- [ ] Update TypeScript types

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/db/license-schema.spec.ts` | `should create license tables` | Tables exist |
| `src/__tests__/db/license-schema.spec.ts` | `should enforce unique key per project` | Duplicate fails |

**User Verification:**
- Action: Run migration, inspect database
- Expected: Three license tables created

---

### Phase 2: License Service - Core license management

**Files (max 5):**
- `src/services/licenses.ts` - New LicenseService class
- `src/types/licenses.ts` - License-specific types
- `src/utils/redis.ts` - Add license cache helpers

**Implementation:**
- [ ] Implement `getLicenseByKey(projectId, key)` with caching
- [ ] Implement `validateLicense(key, instanceName, identifier)` - full validation
- [ ] Implement `activateLicense(key, instanceName, identifier)` - register instance
- [ ] Implement `deactivateLicense(key, identifier)` - remove instance
- [ ] Implement `listCustomerLicenses(projectId, customerId)` - customer's licenses

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/licenses.spec.ts` | `should validate active license` | Returns valid=true |
| `src/__tests__/services/licenses.spec.ts` | `should reject expired license` | Returns valid=false, error=EXPIRED |
| `src/__tests__/services/licenses.spec.ts` | `should reject disabled license` | Returns valid=false, error=DISABLED |
| `src/__tests__/services/licenses.spec.ts` | `should enforce activation limit` | Returns error=LIMIT_REACHED |
| `src/__tests__/services/licenses.spec.ts` | `should deactivate and free up slot` | Activation count decremented |

**User Verification:**
- Action: Create license, call validateLicense()
- Expected: Returns validation result with license details

---

### Phase 3: License REST API - Public and admin endpoints

**Files (max 5):**
- `src/routes/licenses.ts` - License routes
- `src/validators/licenses.ts` - Zod validation schemas
- `src/index.ts` - Register routes

**Implementation:**
- [ ] `POST /v1/licenses/validate` - Validate license (public, rate-limited)
- [ ] `POST /v1/licenses/activate` - Activate on device
- [ ] `POST /v1/licenses/deactivate` - Deactivate from device
- [ ] `GET /v1/licenses` - List licenses (admin, filtered by customer)
- [ ] `GET /v1/licenses/:id` - Get license details
- [ ] `PATCH /v1/licenses/:id` - Update license (disable, change limit)

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/api/licenses.spec.ts` | `POST /licenses/validate returns valid for active license` | 200 with valid=true |
| `src/__tests__/api/licenses.spec.ts` | `POST /licenses/activate creates instance` | 200, activation count increased |
| `src/__tests__/api/licenses.spec.ts` | `POST /licenses/activate fails when limit reached` | 403, ACTIVATION_LIMIT_REACHED |
| `src/__tests__/api/licenses.spec.ts` | `POST /licenses/deactivate removes instance` | 200, activation count decreased |

**User Verification:**
- Action: POST /v1/licenses/validate with valid key
- Expected: Returns 200 with license and validity info

---

### Phase 4: Webhook Handlers - Sync licenses from Lemon Squeezy

**Files (max 5):**
- `src/services/webhook-processor.ts` - Add license handlers
- `src/db/types.ts` - Add license webhook event types
- `src/services/licenses.ts` - Add createFromWebhook, updateFromWebhook

**Implementation:**
- [ ] Add `processLicenseKeyCreated()` - Store new license from webhook
- [ ] Add `processLicenseKeyUpdated()` - Update license status/limit
- [ ] Add event types to LemonSqueezyEventType
- [ ] Update processEvent() switch statement
- [ ] Map LS license fields to local schema

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/webhooks/license-events.spec.ts` | `should create license on license_key_created` | License stored in DB |
| `src/__tests__/webhooks/license-events.spec.ts` | `should update license on license_key_updated` | Status/limit updated |
| `src/__tests__/webhooks/license-events.spec.ts` | `should link license to customer if exists` | customer_id populated |

**User Verification:**
- Action: Purchase product with license in LS, check webhook received
- Expected: License appears in local database

---

### Phase 5: LS API Integration - Fallback and sync

**Files (max 5):**
- `src/services/lemonsqueezy.ts` - Add license API methods
- `src/services/licenses.ts` - Add fallback validation

**Implementation:**
- [ ] Add `validateLicenseViaLS(licenseKey, instanceName, instanceId)` to LS service
- [ ] Add `activateLicenseViaLS(...)` to proxy activation to LS
- [ ] Add `deactivateLicenseViaLS(...)` to proxy deactivation
- [ ] Implement fallback: if local lookup fails, try LS API
- [ ] Sync LS response back to local DB

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/licenses.spec.ts` | `should fallback to LS API when not found locally` | LS API called |
| `src/__tests__/services/licenses.spec.ts` | `should sync LS response to local DB` | License created locally |

**User Verification:**
- Action: Validate license not yet synced locally
- Expected: LS API called, result returned, license synced

---

## 5. Testing Requirements

| What | Required |
|------|----------|
| Test file path | Always |
| Test function name | Always |
| Key assertions | Always |
| Edge cases | Expired license, disabled license, max activations, invalid key format |

---

## 6. Acceptance Criteria

- [ ] All 5 phases complete
- [ ] All specified tests pass
- [ ] `yarn verify` passes
- [ ] Manual: Purchase product with license, verify webhook creates record
- [ ] Manual: Validate license via API
- [ ] Manual: Activate on device, verify count increases
- [ ] Manual: Deactivate, verify count decreases
- [ ] Manual: Hit activation limit, verify rejection

---

## 7. API Reference Summary

```
POST /v1/licenses/validate
     Body: { license_key, instance_name?, identifier? }
     Response: {
       valid: boolean,
       license_key: { id, status, activation_limit, activations_count, expires_at },
       error?: 'INVALID_KEY' | 'EXPIRED' | 'DISABLED' | 'LIMIT_REACHED'
     }

POST /v1/licenses/activate
     Body: { license_key, instance_name, identifier }
     Response: {
       success: boolean,
       instance: { id, instance_name, identifier, activated_at },
       license_key: { activations_count, activation_limit }
     }

POST /v1/licenses/deactivate
     Body: { license_key, identifier }
     Response: { success: boolean, deactivated_at }

GET  /v1/licenses?customer_id={external_id}
     Response: { data: [{ id, key_short, status, product, activations_count, ... }] }

GET  /v1/licenses/:id
     Response: { license_key: {...}, instances: [...] }

PATCH /v1/licenses/:id (Admin)
     Body: { disabled?: boolean, activation_limit?: number }
     Response: { license_key: {...} }
```

---

## 8. Configuration

```env
# License System
LICENSE_VALIDATION_CACHE_TTL_SECONDS=300  # 5 minutes
LICENSE_FALLBACK_TO_LS=true               # Use LS API as fallback
LICENSE_LOG_VALIDATIONS=true              # Store validation logs
```
