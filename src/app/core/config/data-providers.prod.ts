/** STAGING / PRODUCTION providers: Supabase only. */
import { Provider } from '@angular/core';
import { AuthBackend } from '../auth/auth-backend';
import { SupabaseAuthBackend } from '../auth/supabase-auth.backend';
import { DataGateway } from '../data/data-gateway';
import { SupabaseGateway } from '../data/supabase.gateway';

export const DATA_PROVIDERS: Provider[] = [
  { provide: DataGateway, useClass: SupabaseGateway },
  { provide: AuthBackend, useClass: SupabaseAuthBackend },
];
