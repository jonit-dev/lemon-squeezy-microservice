import { env, isMockMode } from '../config/env.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * Lemon Squeezy API response types
 */
export interface LSCheckoutResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      checkout_url: string;
      expires_at: string | null;
      created_at: string;
      first_order_item: {
        variant_id: string;
        quantity: number;
      };
      custom_price: number | null;
      product_options: {
        redirect_url: string;
        cancel_url: string;
      };
      checkout_options: {
        button_color: string | null;
      };
      checkout_data: {
        email: string | null;
        name: string | null;
        custom: Record<string, any>;
      };
    };
    relationships: {
      store: {
        data: {
          id: string;
          type: string;
        };
      };
      variant: {
        data: {
          id: string;
          type: string;
        };
      };
    };
  };
}

export interface LSErrorResponse {
  errors: Array<{
    detail: string;
    status: number;
    title: string;
  }>;
}

export interface LSCustomer {
  id: string;
  type: string;
  attributes: {
    email: string;
    name: string | null;
    city: string | null;
    region: string | null;
    country: string;
    country_locale: string | null;
    zip: string | null;
    created_at: string;
    updated_at: string;
  };
}

/**
 * Lemon Squeezy API Client
 * Handles all communication with the Lemon Squeezy API
 */
export class LemonSqueezyClient {
  private apiKey: string;
  private baseUrl: string;
  private storeId: string;

  constructor() {
    this.apiKey = env.LS_API_KEY;
    this.baseUrl = env.LS_API_URL;
    this.storeId = env.LS_STORE_ID;
  }

  /**
   * Make an authenticated request to the Lemon Squeezy API
   * In mock mode, returns appropriate mock responses for different endpoints
   */
  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    // Handle mock mode for all API calls
    if (isMockMode()) {
      return this.mockRequest<T>(endpoint, options);
    }

    const url = `${this.baseUrl}${endpoint}`;

    const headers = {
      'Accept': 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json',
      'Authorization': `Bearer ${this.apiKey}`,
      ...options.headers,
    };

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      if (!response.ok) {
        const errorData: LSErrorResponse = await response.json();
        const error = errorData.errors?.[0];

        throw new LemonSqueezyError(
          error?.detail || 'API request failed',
          response.status,
          error?.title
        );
      }

      return await response.json();
    } catch (error) {
      if (error instanceof LemonSqueezyError) {
        throw error;
      }
      throw new LemonSqueezyError(
        error instanceof Error ? error.message : 'Network error',
        0,
        'NetworkError'
      );
    }
  }

  /**
   * Generate mock responses for API requests in test mode
   */
  private mockRequest<T>(endpoint: string, options: RequestInit = {}): T {
    const method = options.method || 'GET';

    // Parse subscription ID from endpoint like /subscriptions/ls_sub_123
    const subscriptionMatch = endpoint.match(/\/subscriptions\/([^/]+)/);
    const variantMatch = endpoint.match(/\/variants\/([^/]+)/);
    const invoiceListMatch = endpoint.match(/\/subscription-invoices\?/);
    const invoiceMatch = endpoint.match(/\/subscription-invoices\/([^/]+)/);
    const invoiceCreateMatch = endpoint.match(/\/subscription-invoices$/) && method === 'POST';

    // Handle subscription invoice operations
    if (invoiceCreateMatch) {
      const invoiceId = `inv_${uuidv4()}`;
      return {
        data: {
          id: invoiceId,
          type: 'subscription-invoices',
          attributes: {
            subscription_id: 123456,
            store_id: 1,
            billing_reason: 'initial',
            card_brand: 'visa',
            card_last_four: '4242',
            currency: 'USD',
            currency_rate: '1.00',
            subtotal: 2999,
            discount_total: 0,
            tax: 0,
            total: 2999,
            subtotal_usd: 2999,
            discount_total_usd: 0,
            tax_usd: 0,
            total_usd: 2999,
            status: 'paid',
            status_formatted: 'Paid',
            refunded: false,
            refunded_at: null,
            urls: {
              invoice_url: `https://mock.lemonsqueezy.com/invoice/${invoiceId}`,
            },
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            test_mode: true,
          },
        },
      } as T;
    }

    if (invoiceListMatch) {
      return {
        data: [
          {
            id: `inv_${uuidv4()}`,
            type: 'subscription-invoices',
            attributes: {
              subscription_id: 123456,
              store_id: 1,
              billing_reason: 'initial',
              card_brand: 'visa',
              card_last_four: '4242',
              currency: 'USD',
              currency_rate: '1.00',
              subtotal: 2999,
              discount_total: 0,
              tax: 0,
              total: 2999,
              subtotal_usd: 2999,
              discount_total_usd: 0,
              tax_usd: 0,
              total_usd: 2999,
              status: 'paid',
              status_formatted: 'Paid',
              refunded: false,
              refunded_at: null,
              urls: {
                invoice_url: 'https://mock.lemonsqueezy.com/invoice/mock_1',
              },
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              test_mode: true,
            },
          },
        ],
        meta: {
          page: {
            currentPage: 1,
            from: 1,
            lastPage: 1,
            perPage: 10,
            to: 1,
            total: 1,
          },
        },
        links: {
          first: 'https://api.lemonsqueezy.com/v1/subscription-invoices?page=1',
          last: 'https://api.lemonsqueezy.com/v1/subscription-invoices?page=1',
        },
      } as T;
    }

    if (invoiceMatch) {
      const invoiceId = invoiceMatch[1];
      return {
        data: {
          id: invoiceId,
          type: 'subscription-invoices',
          attributes: {
            subscription_id: 123456,
            store_id: 1,
            billing_reason: 'renewal',
            card_brand: 'visa',
            card_last_four: '4242',
            currency: 'USD',
            currency_rate: '1.00',
            subtotal: 2999,
            discount_total: 0,
            tax: 0,
            total: 2999,
            subtotal_usd: 2999,
            discount_total_usd: 0,
            tax_usd: 0,
            total_usd: 2999,
            status: 'paid',
            status_formatted: 'Paid',
            refunded: false,
            refunded_at: null,
            urls: {
              invoice_url: `https://mock.lemonsqueezy.com/invoice/${invoiceId}`,
            },
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            test_mode: true,
          },
        },
      } as T;
    }

    // Handle subscription operations
    if (subscriptionMatch) {
      const subscriptionId = subscriptionMatch[1];

      if (method === 'DELETE') {
        // Cancel immediately - just return success
        return { success: true } as T;
      }

      if (method === 'PATCH') {
        // Update subscription (cancel at period end, resume, pause, change plan)
        const body = options.body ? JSON.parse(options.body as string) : {};
        const attributes = body?.data?.attributes || {};

        return {
          data: {
            id: subscriptionId,
            type: 'subscriptions',
            attributes: {
              status: 'active',
              cancelled: attributes.cancelled ?? false,
              pause: attributes.pause || null,
              variant_id: attributes.variant_id || 'ls_var_456',
              price: 2999, // Mock price for plan changes
              ...attributes,
            },
          },
        } as T;
      }

      // GET subscription
      return {
        data: {
          id: subscriptionId,
          type: 'subscriptions',
          attributes: {
            status: 'active',
            variant_id: 'ls_var_456',
            cancelled: false,
            pause: null,
          },
        },
      } as T;
    }

    // Handle variant operations
    if (variantMatch) {
      const variantId = variantMatch[1];
      return {
        data: {
          id: variantId,
          type: 'variants',
          attributes: {
            price: 2999, // Mock price
            name: 'Mock Variant',
          },
        },
      } as T;
    }

    // Default mock response
    return {
      data: {
        id: `mock_${uuidv4()}`,
        type: 'unknown',
        attributes: {},
      },
    } as T;
  }

  /**
   * Create a checkout session for a variant
   */
  async createCheckout(params: {
    variantId: string;
    customerEmail?: string;
    customerName?: string;
    successUrl?: string;
    cancelUrl?: string;
    discountCode?: string;
    customPrice?: number;
    quantity?: number;
    metadata?: Record<string, any>;
  }): Promise<LSCheckoutResponse> {
    const {
      variantId,
      customerEmail,
      customerName,
      successUrl,
      cancelUrl,
      discountCode,
      customPrice,
      quantity = 1,
      metadata = {},
    } = params;

    // Return mock response in mock mode
    if (isMockMode()) {
      const checkoutId = `chk_${uuidv4()}`;
      return {
        data: {
          id: checkoutId,
          type: 'checkouts',
          attributes: {
            checkout_url: `https://mock.lemonsqueezy.com/checkout/${checkoutId}`,
            expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            created_at: new Date().toISOString(),
            first_order_item: {
              variant_id: variantId,
              quantity,
            },
            custom_price: customPrice || null,
            product_options: {
              redirect_url: successUrl || '',
              cancel_url: cancelUrl || '',
            },
            checkout_options: {
              button_color: null,
            },
            checkout_data: {
              email: customerEmail || null,
              name: customerName || null,
              custom: metadata,
            },
          },
          relationships: {
            store: {
              data: {
                id: this.storeId,
                type: 'stores',
              },
            },
            variant: {
              data: {
                id: variantId,
                type: 'variants',
              },
            },
          },
        },
      };
    }

    const body = {
      data: {
        type: 'checkouts',
        attributes: {
          checkout_data: {
            email: customerEmail || null,
            name: customerName || null,
            custom: metadata,
          },
          checkout_options: {
            redirect_url: successUrl,
            cancel_url: cancelUrl,
          },
          custom_price: customPrice || null,
          discount_code: discountCode || null,
        },
        relationships: {
          store: {
            data: {
              type: 'stores',
              id: this.storeId,
            },
          },
          variant: {
            data: {
              type: 'variants',
              id: variantId,
            },
          },
        },
      },
    };

    return this.request<LSCheckoutResponse>('/checkouts', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * Get customer information
   */
  async getCustomer(customerId: string): Promise<{ data: LSCustomer }> {
    return this.request<{ data: LSCustomer }>(`/customers/${customerId}`);
  }

  /**
   * List all products in the store
   */
  async getProducts(): Promise<any> {
    return this.request(`/products?filter[store_id]=${this.storeId}`);
  }

  /**
   * Get variant details
   */
  async getVariant(variantId: string): Promise<any> {
    return this.request(`/variants/${variantId}`);
  }

  /**
   * Get subscription invoices
   * @param subscriptionId - Lemon Squeezy subscription ID
   * @param params - Optional query parameters
   * @returns List of invoices for the subscription
   */
  async getSubscriptionInvoices(
    subscriptionId: string,
    params?: {
      page?: number;
      per_page?: number;
      status?: string;
    }
  ): Promise<LSInvoicesResponse> {
    // Build query string
    const queryParams = new URLSearchParams();
    queryParams.set('filter[subscription_id]', subscriptionId);
    if (params?.page) queryParams.set('page[number]', String(params.page));
    if (params?.per_page) queryParams.set('page[size]', String(params.per_page));
    if (params?.status) queryParams.set('filter[status]', params.status);

    return this.request<LSInvoicesResponse>(`/subscription-invoices?${queryParams.toString()}`);
  }

  /**
   * Generate a subscription invoice
   * @param subscriptionId - Lemon Squeezy subscription ID
   * @returns Generated invoice data
   */
  async generateSubscriptionInvoice(subscriptionId: string): Promise<LSInvoiceResponse> {
    return this.request<LSInvoiceResponse>('/subscription-invoices', {
      method: 'POST',
      body: JSON.stringify({
        data: {
          type: 'subscription-invoices',
          relationships: {
            subscription: {
              data: {
                type: 'subscriptions',
                id: subscriptionId,
              },
            },
          },
        },
      }),
    });
  }

  /**
   * Get a single subscription invoice
   * @param invoiceId - Lemon Squeezy invoice ID
   * @returns Invoice data
   */
  async getSubscriptionInvoice(invoiceId: string): Promise<LSInvoiceResponse> {
    return this.request<LSInvoiceResponse>(`/subscription-invoices/${invoiceId}`);
  }

  /**
   * Create a usage record for metered billing
   * Reports usage to Lemon Squeezy for a subscription item
   * @param subscriptionItemId - The subscription item ID to report usage for
   * @param quantity - The usage quantity to report
   * @param action - 'increment' to add to existing usage, 'set' to replace
   * @returns Created usage record
   */
  async createUsageRecord(
    subscriptionItemId: string,
    quantity: number,
    action: 'increment' | 'set' = 'increment'
  ): Promise<LSUsageRecordResponse> {
    // Return mock response in mock mode
    if (isMockMode()) {
      return {
        data: {
          id: `usage_${uuidv4()}`,
          type: 'usage-records',
          attributes: {
            subscription_item_id: parseInt(subscriptionItemId, 10),
            quantity,
            action,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        },
      };
    }

    return this.request<LSUsageRecordResponse>('/usage-records', {
      method: 'POST',
      body: JSON.stringify({
        data: {
          type: 'usage-records',
          attributes: {
            quantity,
            action,
          },
          relationships: {
            'subscription-item': {
              data: {
                type: 'subscription-items',
                id: subscriptionItemId,
              },
            },
          },
        },
      }),
    });
  }

  /**
   * Get subscription items for a subscription
   * Needed to find the subscription item ID for usage reporting
   * @param subscriptionId - The subscription ID
   * @returns List of subscription items
   */
  async getSubscriptionItems(subscriptionId: string): Promise<LSSubscriptionItemsResponse> {
    // Return mock response in mock mode
    if (isMockMode()) {
      return {
        data: [
          {
            id: `subitem_${subscriptionId}_1`,
            type: 'subscription-items',
            attributes: {
              subscription_id: parseInt(subscriptionId, 10),
              price_id: 123456,
              quantity: 1,
              is_usage_based: true,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          },
        ],
        meta: {
          page: {
            currentPage: 1,
            from: 1,
            lastPage: 1,
            perPage: 10,
            to: 1,
            total: 1,
          },
        },
      };
    }

    return this.request<LSSubscriptionItemsResponse>(
      `/subscription-items?filter[subscription_id]=${subscriptionId}`
    );
  }
}

/**
 * Lemon Squeezy Invoice types
 */
export interface LSInvoice {
  id: string;
  type: string;
  attributes: {
    subscription_id: number;
    store_id: number;
    billing_reason: string;
    card_brand: string;
    card_last_four: string;
    currency: string;
    currency_rate: string;
    subtotal: number;
    discount_total: number;
    tax: number;
    total: number;
    subtotal_usd: number;
    discount_total_usd: number;
    tax_usd: number;
    total_usd: number;
    status: string;
    status_formatted: string;
    refunded: boolean;
    refunded_at: string | null;
    urls: {
      invoice_url: string;
    };
    created_at: string;
    updated_at: string;
    test_mode: boolean;
  };
}

export interface LSInvoicesResponse {
  data: LSInvoice[];
  meta: {
    page: {
      currentPage: number;
      from: number;
      lastPage: number;
      perPage: number;
      to: number;
      total: number;
    };
  };
  links: {
    first: string;
    last: string;
  };
}

export interface LSInvoiceResponse {
  data: LSInvoice;
}

/**
 * Lemon Squeezy Usage Record types
 */
export interface LSUsageRecord {
  id: string;
  type: string;
  attributes: {
    subscription_item_id: number;
    quantity: number;
    action: 'increment' | 'set';
    created_at: string;
    updated_at: string;
  };
}

export interface LSUsageRecordResponse {
  data: LSUsageRecord;
}

/**
 * Lemon Squeezy Subscription Item types
 */
export interface LSSubscriptionItem {
  id: string;
  type: string;
  attributes: {
    subscription_id: number;
    price_id: number;
    quantity: number;
    is_usage_based: boolean;
    created_at: string;
    updated_at: string;
  };
}

export interface LSSubscriptionItemsResponse {
  data: LSSubscriptionItem[];
  meta: {
    page: {
      currentPage: number;
      from: number;
      lastPage: number;
      perPage: number;
      to: number;
      total: number;
    };
  };
}

/**
 * Custom error class for Lemon Squeezy API errors
 */
export class LemonSqueezyError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public code?: string
  ) {
    super(message);
    this.name = 'LemonSqueezyError';
  }
}

/**
 * Singleton instance
 */
let lsClient: LemonSqueezyClient | null = null;

export function getLemonSqueezyClient(): LemonSqueezyClient {
  if (!lsClient) {
    lsClient = new LemonSqueezyClient();
  }
  return lsClient;
}

/**
 * Retry logic for API calls
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries?: number;
    baseDelay?: number;
    maxDelay?: number;
  } = {}
): Promise<T> {
  const { maxRetries = 3, baseDelay = 1000, maxDelay = 10000 } = options;

  let lastError: Error;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      // Don't retry on client errors (4xx) except 429 (rate limit)
      if (error instanceof LemonSqueezyError) {
        if (error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 429) {
          throw error;
        }
      }

      // Don't retry on the last attempt
      if (attempt === maxRetries) {
        throw error;
      }

      // Calculate delay with exponential backoff
      const delay = Math.min(baseDelay * Math.pow(2, attempt), maxDelay);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  throw lastError!;
}
