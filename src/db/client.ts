import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

let supabase: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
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

  return supabase;
}

export async function testDatabaseConnection(): Promise<boolean> {
  try {
    const client = getSupabaseClient();
    const { error } = await client.from('_test_connection_').select('*').limit(1);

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
