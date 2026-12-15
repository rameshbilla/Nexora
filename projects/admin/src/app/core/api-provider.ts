/**
 * DEVELOPMENT provider. angular.json swaps this file for api-provider.prod.ts in production
 * builds, so the mock backend and its synthetic data are never shipped.
 */
import { Provider } from '@angular/core';
import { environment } from '../../environments/environment';
import { AdminApi, HttpAdminApi } from './api';
import { MockAdminApi } from './api.mock';

export const API_PROVIDERS: Provider[] = [{ provide: AdminApi, useClass: environment.mockApi ? MockAdminApi : HttpAdminApi }];
