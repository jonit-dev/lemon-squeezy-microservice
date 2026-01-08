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
