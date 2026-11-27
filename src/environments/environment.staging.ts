export const environment = {
  name: 'staging' as const,
  production: true,
  useMockData: false,
  // Public values only: the anon key is safe to ship because every table is protected by RLS.
  supabaseUrl: 'https://qtfhahmvycvyrhjjwfss.supabase.co',
  supabaseAnonKey: 'sb_publishable_ukBTUCcSBvNkxSdbxNobDQ_RcXqklSb',
  // Set to true only after android/app/google-services.json (Firebase) is added; without it
  // PushNotifications.register() crashes the app on Android.
  pushEnabled: false,
  oauthRedirect: 'app.nexora.android://auth/callback',
  privacyPolicyUrl: 'https://nexora.app/privacy',
  deleteAccountUrl: 'https://nexora.app/delete-account',
  supportEmail: 'support@nexora.app',
  appVersion: '0.1.0',
};
