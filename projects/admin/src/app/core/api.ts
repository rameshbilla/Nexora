import { Injectable } from '@angular/core';
import { environment } from '../../environments/environment';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The console's only way to reach the backend: one POST per action to the admin-api function. */
export abstract class AdminApi {
  abstract call<T>(action: string, data: unknown, token: string | null): Promise<T>;
}

@Injectable()
export class HttpAdminApi extends AdminApi {
  async call<T>(action: string, data: unknown, token: string | null): Promise<T> {
    let res: Response;
    try {
      res = await fetch(environment.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: environment.apiKey, ...(token ? { 'x-admin-token': token } : {}) },
        body: JSON.stringify({ action, data: data ?? {} }),
        credentials: 'omit',
        cache: 'no-store',
      });
    } catch {
      throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection.');
    }
    let body: { data?: T; error?: { code: string; message: string } } = {};
    try {
      body = await res.json();
    } catch {
      /* non-JSON gateway error */
    }
    if (!res.ok || body.error) throw new ApiError(res.status, body.error?.code ?? 'server', body.error?.message ?? `Request failed (${res.status}).`);
    return body.data as T;
  }
}
