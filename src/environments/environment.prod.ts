export const environment = {
  name: 'production' as const,
  production: true,
  useMockData: false,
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
