import { InjectionToken } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';
import { watchedFetch } from '../auth/account-blocked';
import { secureAuthStorage } from '../native/secure-storage';

/**
 * The single Supabase client. It only ever holds the public anon key; data access is
 * restricted per user by Row Level Security on every table.
 */
export const SUPABASE = new InjectionToken<SupabaseClient>('SUPABASE', {
  providedIn: 'root',
  factory: () =>
    createClient(environment.supabaseUrl, environment.supabaseAnonKey, {
      auth: {
        storage: secureAuthStorage,
        storageKey: 'nexora.auth',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'pkce',
      },
      global: { fetch: watchedFetch },
      realtime: { params: { eventsPerSecond: 5 } },
    }),
});
