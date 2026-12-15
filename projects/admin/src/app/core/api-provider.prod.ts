/** PRODUCTION provider: the real admin-api Edge Function only. */
import { Provider } from '@angular/core';
import { AdminApi, HttpAdminApi } from './api';

export const API_PROVIDERS: Provider[] = [{ provide: AdminApi, useClass: HttpAdminApi }];
