import { registerPlugin, WebPlugin } from '@capacitor/core';

export interface BiometricAvailability {
  available: boolean;
  /** 'strong' = Class 3 biometrics; 'device_credential' = PIN/pattern only. */
  level: 'strong' | 'device_credential' | 'none';
  reason?: string;
}

/**
 * androidx.biometric BiometricPrompt, implemented in
 * android/app/src/main/java/app/nexora/plugins/biometric/BiometricPlugin.kt.
 */
export interface BiometricPlugin {
  isAvailable(): Promise<BiometricAvailability>;
  authenticate(options: { title: string; subtitle?: string; allowDeviceCredential?: boolean }): Promise<{ success: boolean; error?: string }>;
}

class BiometricWeb extends WebPlugin implements BiometricPlugin {
  async isAvailable(): Promise<BiometricAvailability> {
    return { available: false, level: 'none', reason: 'Biometrics are available on Android only.' };
  }
  async authenticate() {
    // In the browser there is nothing to verify against; unlocking is allowed so development is possible.
    return { success: true };
  }
}

export const Biometric = registerPlugin<BiometricPlugin>('NexoraBiometric', {
  web: () => new BiometricWeb(),
});
