import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { v4 as uuidv4 } from 'uuid';
import { env, isMockMode } from '../config/env.js';
import { logger } from '../utils/logger.js';

let supabase: SupabaseClient | MockSupabaseClient | null = null;

/**
 * Mock Supabase client for development/testing
 * Provides an in-memory database that mimics Supabase's API
 */
export class MockSupabaseClient {
  private data: Map<string, Map<string, any>>;

  constructor() {
    // Initialize with empty tables
    this.data = new Map([
      ['projects', new Map()],
      ['api_keys', new Map()],
      ['products', new Map()],
      ['customers', new Map()],
      ['transactions', new Map()],
      ['subscriptions', new Map()],
      ['webhook_deliveries', new Map()],
      ['idempotency_keys', new Map()],
      // PRD-002: Credit system tables
      ['credit_pools', new Map()],
      ['credit_balances', new Map()],
      ['credit_transactions', new Map()],
      ['usage_records', new Map()],
    ]);

    // Seed with test data
    this.seedTestData();
  }

  /**
   * Parse select clause and extract join information
   * Supports syntax like: '*, customer:customers!inner(email, name)'
   */
  private parseSelectClause(selectClause: string): {
    columns: string[];
    joins: Array<{ alias: string; table: string; columns: string[] }>;
  } {
    const columns: string[] = [];
    const joins: Array<{ alias: string; table: string; columns: string[] }> = [];

    // Split by comma, respecting parentheses
    const parts: string[] = [];
    let current = '';
    let parenDepth = 0;

    for (let i = 0; i < selectClause.length; i++) {
      const char = selectClause[i];
      if (char === '(') parenDepth++;
      if (char === ')') parenDepth--;
      if (char === ',' && parenDepth === 0) {
        parts.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    if (current.trim()) parts.push(current.trim());

    for (const part of parts) {
      // Check for join syntax: alias:table!inner(columns)
      const joinMatch = part.match(/^(\w+):(\w+)!inner\(([^)]+)\)$/);
      if (joinMatch) {
        joins.push({
          alias: joinMatch[1],
          table: joinMatch[2],
          columns: joinMatch[3].split(',').map(c => c.trim()),
        });
      } else if (part !== '*') {
        columns.push(part);
      }
    }

    return { columns, joins };
  }

  /**
   * Apply joins to the result set
   */
  private applyJoins(
    items: any[],
    joins: Array<{ alias: string; table: string; columns: string[] }>
  ): any[] {
    return items.map((item: any) => {
      const result: any = { ...item };

      for (const join of joins) {
        const relatedTable = this.data.get(join.table);
        if (!relatedTable) continue;

        // Find the related record using foreign key
        // For subscriptions: customer_id -> customers.id, product_id -> products.id
        const foreignKey = `${join.alias}_id` as keyof typeof item;
        const relatedId = item[foreignKey];

        if (relatedId) {
          const relatedRecord = relatedTable.get(relatedId);
          if (relatedRecord) {
            // Handle '*' to copy all fields from related record
            if (join.columns.length === 1 && join.columns[0] === '*') {
              result[join.alias] = { ...relatedRecord };
            } else {
              result[join.alias] = {};
              for (const col of join.columns) {
                result[join.alias][col] = relatedRecord[col];
              }
            }
          } else {
            result[join.alias] = null;
          }
        } else {
          // If no foreign key value, set the join field to null
          result[join.alias] = null;
        }
      }

      return result;
    });
  }

  /**
   * Apply column projection to items
   * If selectColumns is '*', returns all fields
   * Otherwise, returns only the specified fields
   */
  private applyColumnProjection(items: any[], selectColumns: string): any[] {
    if (selectColumns === '*') {
      return items;
    }

    const columns = selectColumns.split(',').map(c => c.trim());
    return items.map((item: any) => {
      const projected: any = {};
      for (const col of columns) {
        if (col in item) {
          projected[col] = item[col];
        }
      }
      return projected;
    });
  }

  /**
   * Expose internal data for testing purposes
   * This allows integration tests to verify database state
   */
  get _mockData() {
    return {
      projects: this.data.get('projects')!,
      api_keys: this.data.get('api_keys')!,
      products: this.data.get('products')!,
      customers: this.data.get('customers')!,
      transactions: this.data.get('transactions')!,
      subscriptions: this.data.get('subscriptions')!,
      webhook_deliveries: this.data.get('webhook_deliveries')!,
      idempotency_keys: this.data.get('idempotency_keys')!,
      // PRD-002: Credit system tables
      credit_pools: this.data.get('credit_pools')!,
      credit_balances: this.data.get('credit_balances')!,
      credit_transactions: this.data.get('credit_transactions')!,
      usage_records: this.data.get('usage_records')!,
    };
  }

  /**
   * Clear all mock data (useful for testing)
   */
  _clearAllData() {
    for (const table of this.data.values()) {
      table.clear();
    }
  }

  /**
   * Clear data for a specific table
   */
  _clearTable(tableName: string) {
    const table = this.data.get(tableName);
    if (table) {
      table.clear();
    }
  }

  private seedTestData() {
    const testProjectId = uuidv4();
    const testApiKeyId = uuidv4();
    const testProductId = uuidv4();
    const testCustomerId = uuidv4();
    const testSubscriptionId = uuidv4();

    // Create test project
    this.data.get('projects')!.set(testProjectId, {
      id: testProjectId,
      name: 'Test Project',
      slug: 'test-project',
      webhook_url: 'https://test.example.com/webhooks',
      webhook_secret: 'test-webhook-secret',
      from_email: 'test@test.com',
      emails_enabled: true,
      email_settings: {},
      metadata: {},
      created_at: new Date().toISOString(),
    });

    // Create test API key
    this.data.get('api_keys')!.set(testApiKeyId, {
      id: testApiKeyId,
      project_id: testProjectId,
      key_hash: 'dGVzdC1hcGkta2V5', // base64 of 'test-api-key'
      key_prefix: 'lp_test_',
      name: 'Test API Key',
      is_active: true,
      last_used_at: null,
      expires_at: null,
      created_at: new Date().toISOString(),
    });

    // Create test product
    this.data.get('products')!.set(testProductId, {
      id: testProductId,
      project_id: testProjectId,
      ls_product_id: 'ls_prod_123',
      ls_variant_id: 'ls_var_456',
      name: 'Pro Monthly',
      type: 'subscription',
      credits_amount: null,
      is_active: true,
      metadata: {},
      created_at: new Date().toISOString(),
    });

    // Create test customer
    this.data.get('customers')!.set(testCustomerId, {
      id: testCustomerId,
      project_id: testProjectId,
      external_id: 'user_123',
      ls_customer_id: 'ls_cust_123',
      email: 'test@example.com',
      name: 'Test User',
      metadata: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    // Create test subscription
    this.data.get('subscriptions')!.set(testSubscriptionId, {
      id: testSubscriptionId,
      project_id: testProjectId,
      customer_id: testCustomerId,
      product_id: testProductId,
      ls_subscription_id: 'ls_sub_123',
      ls_variant_id: 'ls_var_456',
      status: 'active',
      cancel_at_period_end: false,
      current_period_start: new Date().toISOString(),
      current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      paused_at: null,
      cancelled_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    logger.info('Mock database seeded with test data');
  }

  from(table: string) {
    const tableData = this.data.get(table) || new Map();

    // Move state outside buildQuery so it persists across chained calls
    const filters: Array<{ field: string; value: any; operator: 'eq' | 'gte' | 'gt' | 'lte' | 'lt' }> = [];
    let orderBy: { field: string; ascending: boolean } | null = null;
    let rangeLimit: { offset: number; limit: number } | null = null;
    let limitCount: number | null = null;
    let selectColumns = '*';

    const buildQuery = () => {
      return {
        select: (columns: string = '*') => {
          selectColumns = columns;
          return buildQuery();
        },

        eq: (field: string, value: any) => {
          filters.push({ field, value, operator: 'eq' });
          return buildQuery();
        },

        gte: (field: string, value: any) => {
          filters.push({ field, value, operator: 'gte' });
          return buildQuery();
        },

        gt: (field: string, value: any) => {
          filters.push({ field, value, operator: 'gt' });
          return buildQuery();
        },

        lte: (field: string, value: any) => {
          filters.push({ field, value, operator: 'lte' });
          return buildQuery();
        },

        lt: (field: string, value: any) => {
          filters.push({ field, value, operator: 'lt' });
          return buildQuery();
        },

        limit: (count: number) => {
          limitCount = count;
          return buildQuery();
        },

        order: (field: string, options: { ascending: boolean }) => {
          orderBy = { field, ascending: options.ascending };
          return buildQuery();
        },

        range: (offset: number, limit: number) => {
          rangeLimit = { offset, limit };
          return buildQuery();
        },

        single: async () => {
          let items = Array.from(tableData.values());

          // Apply filters
          for (const filter of filters) {
            switch (filter.operator) {
              case 'eq':
                items = items.filter((item: any) => item[filter.field] === filter.value);
                break;
              case 'gte':
                items = items.filter((item: any) => item[filter.field] >= filter.value);
                break;
              case 'gt':
                items = items.filter((item: any) => item[filter.field] > filter.value);
                break;
              case 'lte':
                items = items.filter((item: any) => item[filter.field] <= filter.value);
                break;
              case 'lt':
                items = items.filter((item: any) => item[filter.field] < filter.value);
                break;
            }
          }

          // Apply limit
          if (limitCount !== null) {
            items = items.slice(0, limitCount);
          }

          if (items.length === 0) {
            return { data: null, error: { message: 'Not found', code: 'PGRST116' } };
          }

          // Parse select clause and apply joins
          const { columns, joins } = this.parseSelectClause(selectColumns);
          items = this.applyJoins(items, joins);

          // Apply column projection for non-join columns
          if (columns.length > 0) {
            items = this.applyColumnProjection(items, columns.join(','));
          }

          return { data: items[0], error: null };
        },

        then: async (resolve: any) => {
          let items = Array.from(tableData.values());

          // Apply filters
          for (const filter of filters) {
            switch (filter.operator) {
              case 'eq':
                items = items.filter((item: any) => item[filter.field] === filter.value);
                break;
              case 'gte':
                items = items.filter((item: any) => item[filter.field] >= filter.value);
                break;
              case 'gt':
                items = items.filter((item: any) => item[filter.field] > filter.value);
                break;
              case 'lte':
                items = items.filter((item: any) => item[filter.field] <= filter.value);
                break;
              case 'lt':
                items = items.filter((item: any) => item[filter.field] < filter.value);
                break;
            }
          }

          // Apply sorting
          if (orderBy) {
            const { field, ascending } = orderBy;
            items.sort((a: any, b: any) => {
              const aVal = a[field];
              const bVal = b[field];
              return ascending
                ? aVal > bVal ? 1 : -1
                : aVal < bVal ? 1 : -1;
            });
          }

          // Get count BEFORE pagination (on filtered/sorted data)
          const count = items.length;

          // Apply pagination BEFORE joins (to avoid joining data we won't return)
          if (rangeLimit) {
            items = items.slice(rangeLimit.offset, rangeLimit.limit + 1);
          } else if (limitCount !== null) {
            items = items.slice(0, limitCount);
          }

          // Parse select clause and apply joins (after pagination)
          const { columns, joins } = this.parseSelectClause(selectColumns);
          items = this.applyJoins(items, joins);

          // Apply column projection if specific columns requested (not '*')
          if (columns.length > 0) {
            items = this.applyColumnProjection(items, columns.join(','));
          }

          return resolve({ data: items, error: null, count });
        },

        insert: (data: any | any[]) => {
          const items = Array.isArray(data) ? data : [data];
          const insertedItems: any[] = [];

          for (const item of items) {
            const id = item.id || uuidv4();
            const record = { ...item, id, created_at: new Date().toISOString() };
            tableData.set(id, record);
            insertedItems.push(record);
          }

          return {
            select: () => ({
              single: async () => ({ data: insertedItems[0], error: null }),
              then: async (resolve: any) => resolve({ data: insertedItems, error: null }),
            }),
            single: async () => ({ data: insertedItems[0], error: null }),
            then: async (resolve: any) => resolve({ data: insertedItems, error: null }),
          };
        },

        upsert: (data: any, options?: any) => {
          const items = Array.isArray(data) ? data : [data];
          const upsertedItems: any[] = [];

          for (const item of items) {
            // Check if there's a conflict target to find existing record
            let existingId: string | null = null;
            if (options?.onConflict) {
              // Find existing record by conflict target
              for (const [id, record] of tableData.entries()) {
                if ((record as any)[options.onConflict] === (item as any)[options.onConflict]) {
                  existingId = id;
                  break;
                }
              }
            }

            if (existingId) {
              // Update existing record
              const existing = tableData.get(existingId)!;
              const updatedItem = { ...existing, ...item, updated_at: new Date().toISOString() };
              tableData.set(existingId, updatedItem);
              upsertedItems.push(updatedItem);
            } else {
              // Insert new record
              const id = item.id || uuidv4();
              const record = { ...item, id, created_at: new Date().toISOString() };
              tableData.set(id, record);
              upsertedItems.push(record);
            }
          }

          return {
            select: () => ({
              single: async () => ({ data: upsertedItems[0], error: null }),
              then: async (resolve: any) => resolve({ data: upsertedItems, error: null }),
            }),
            single: async () => ({ data: upsertedItems[0], error: null }),
            then: async (resolve: any) => resolve({ data: upsertedItems, error: null }),
          };
        },

        update: (updates: any) => {
          return {
            eq: (field: string, value: any) => {
              let updated: any = null;
              for (const [id, item] of tableData.entries()) {
                if ((item as any)[field] === value) {
                  const updatedItem = { ...item, ...updates, updated_at: new Date().toISOString() };
                  tableData.set(id, updatedItem);
                  updated = updatedItem;
                }
              }
              return {
                select: () => ({
                  single: async () => ({ data: updated, error: updated ? null : { message: 'Not found' } }),
                }),
                single: async () => ({ data: updated, error: updated ? null : { message: 'Not found' } }),
                then: async (resolve: any) => resolve({ data: updated, error: null }),
              };
            },
          };
        },

        delete: () => {
          const deleteBuilder = (deleteFilters: typeof filters) => {
            const deletedItems: any[] = [];
            for (const [id, item] of tableData.entries()) {
              let matches = true;
              for (const filter of deleteFilters) {
                switch (filter.operator) {
                  case 'eq':
                    if ((item as any)[filter.field] !== filter.value) matches = false;
                    break;
                  case 'gte':
                    if ((item as any)[filter.field] < filter.value) matches = false;
                    break;
                  case 'gt':
                    if ((item as any)[filter.field] <= filter.value) matches = false;
                    break;
                  case 'lte':
                    if ((item as any)[filter.field] > filter.value) matches = false;
                    break;
                  case 'lt':
                    if ((item as any)[filter.field] >= filter.value) matches = false;
                    break;
                }
              }
              if (matches) {
                deletedItems.push(item);
                tableData.delete(id);
              }
            }
            return {
              select: () => ({
                then: async (resolve: any) => resolve({ data: deletedItems, error: null }),
              }),
              then: async (resolve: any) => resolve({ data: deletedItems, error: null }),
            };
          };

          return {
            eq: (field: string, value: any) => {
              return deleteBuilder([{ field, value, operator: 'eq' }]);
            },
            lt: (field: string, value: any) => {
              return deleteBuilder([{ field, value, operator: 'lt' }]);
            },
            lte: (field: string, value: any) => {
              return deleteBuilder([{ field, value, operator: 'lte' }]);
            },
            gt: (field: string, value: any) => {
              return deleteBuilder([{ field, value, operator: 'gt' }]);
            },
            gte: (field: string, value: any) => {
              return deleteBuilder([{ field, value, operator: 'gte' }]);
            },
          };
        },
      };
    };

    return buildQuery();
  }

  async rpc(_name: string, _params?: any) {
    return { data: null, error: null };
  }
}

export function getSupabaseClient(): SupabaseClient | MockSupabaseClient {
  if (!supabase) {
    if (isMockMode()) {
      supabase = new MockSupabaseClient();
      logger.info('Mock Supabase client initialized (in-memory database)');
    } else {
      supabase = createClient(
        env.SUPABASE_URL,
        env.SUPABASE_SERVICE_ROLE_KEY,
        {
          auth: {
            autoRefreshToken: false,
            persistSession: false,
          },
          db: {
            schema: 'public',
          },
          global: {
            headers: {
              'x-service-role': 'true',
            },
          },
        }
      );

      logger.info({
        url: env.SUPABASE_URL,
        hasKey: !!env.SUPABASE_SERVICE_ROLE_KEY
      }, 'Supabase client initialized');
    }
  }

  return supabase;
}

export async function testDatabaseConnection(): Promise<boolean> {
  if (isMockMode()) {
    logger.info('Mock mode: Skipping database connection test');
    return true;
  }

  try {
    const client = getSupabaseClient();
    const { error } = await (client as SupabaseClient).from('_test_connection_').select('*').limit(1);

    if (error && error.code !== 'PGRST116') {
      throw error;
    }

    logger.info('Database connection successful');
    return true;
  } catch (error) {
    logger.error({ error }, 'Database connection failed');
    return false;
  }
}

export default getSupabaseClient;
