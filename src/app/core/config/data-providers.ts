/**
 * DEVELOPMENT providers. angular.json replaces this file with data-providers.prod.ts for
 * staging and production builds, so the mock gateway and dev auth are never shipped.
 */
import { Provider } from '@angular/core';
import { AuthBackend } from '../auth/auth-backend';
import { DevAuthBackend } from '../auth/dev-auth.backend';
import { SupabaseAuthBackend } from '../auth/supabase-auth.backend';
import { DataGateway } from '../data/data-gateway';
import { MockGateway } from '../data/dev/mock.gateway';
import { SupabaseGateway } from '../data/supabase.gateway';
import { environment } from '../../../environments/environment';

export const DATA_PROVIDERS: Provider[] = environment.useMockData
  ? [
      { provide: DataGateway, useClass: MockGateway },
      { provide: AuthBackend, useClass: DevAuthBackend },
    ]
  : [
      { provide: DataGateway, useClass: SupabaseGateway },
      { provide: AuthBackend, useClass: SupabaseAuthBackend },
    ];
