export const environment = {
  name: 'production' as const,
  production: true,
  useMockData: false,
  supabaseUrl: 'https://qtfhahmvycvyrhjjwfss.supabase.co',
  supabaseAnonKey: 'sb_publishable_ukBTUCcSBvNkxSdbxNobDQ_RcXqklSb',
  // Needs android/app/google-services.json (Firebase project nexora-admin-console); without it
  // PushNotifications.register() crashes the app on Android.
  pushEnabled: true,
  oauthRedirect: 'app.nexora.android://auth/callback',
  /** Web page of customers' activation links (web/portal, Firebase Hosting). '' = not published: invitations carry the code only. */
  portalUrl: '',
  privacyPolicyUrl: 'https://nexora.app/privacy',
  deleteAccountUrl: 'https://nexora.app/delete-account',
  supportEmail: 'support@nexora.app',
  appVersion: '0.6.8',
};
