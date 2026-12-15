/**
 * Development: `mockApi` runs the console against an in-memory backend (core/api.mock.ts) with
 * synthetic data, so every screen works without Supabase. Production builds replace this file
 * and the API provider, so the mock is never shipped.
 */
export const environment = {
  production: false,
  mockApi: true,
  apiUrl: 'http://127.0.0.1:54321/functions/v1/admin-api',
  // Public (publishable) key only, needed by the Supabase gateway. Never a service-role key.
  apiKey: 'local-dev-anon-key',
};
