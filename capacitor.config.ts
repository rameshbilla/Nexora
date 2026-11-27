import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.nexora.android',
  appName: 'Nexora',
  webDir: 'www',
  android: {
    // Release builds must never allow cleartext traffic or WebView debugging.
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: '#4B2BD6', showSpinner: false },
    LocalNotifications: { smallIcon: 'ic_stat_nexora', iconColor: '#5B3FE4' },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
    Keyboard: { resize: 'body' },
    CapacitorSQLite: {
      androidIsEncryption: true,
      androidBiometric: { biometricAuth: false },
    },
  },
};

export default config;
