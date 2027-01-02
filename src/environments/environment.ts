/**
 * Development environment.
 * `useMockData: true` swaps the Supabase gateway for an in-memory gateway seeded with
 * synthetic data, so every screen works offline without a backend. This flag is
 * false in staging and production, and the mock module is never referenced there.
 */
export const environment = {
  name: 'development' as const,
  production: false,
  useMockData: true,
  supabaseUrl: 'http://127.0.0.1:54321',
  supabaseAnonKey: 'local-dev-anon-key',
  // Set to true only after android/app/google-services.json (Firebase) is added; without it
  // PushNotifications.register() crashes the app on Android.
  pushEnabled: false,
  oauthRedirect: 'app.nexora.android://auth/callback',
  /** Web page of customers' activation links (web/portal, Firebase Hosting). '' = not published: invitations carry the code only. */
  portalUrl: '',
  privacyPolicyUrl: 'https://nexora.app/privacy',
  deleteAccountUrl: 'https://nexora.app/delete-account',
  supportEmail: 'support@nexora.app',
  appVersion: '0.7.0',
};
