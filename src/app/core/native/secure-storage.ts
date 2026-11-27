import { registerPlugin, WebPlugin } from '@capacitor/core';

/**
 * Keystore-backed key/value storage, implemented in Kotlin by
 * android/app/src/main/java/app/nexora/plugins/securestore/SecureStorePlugin.kt
 * (AES-256-GCM, key held in Android Keystore, ciphertext in private SharedPreferences).
 */
export interface SecureStorePlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Browser fallback used only by `ionic serve` during development. It is NOT secure storage;
 * release builds run on Android where the native plugin is used.
 */
class SecureStoreWeb extends WebPlugin implements SecureStorePlugin {
  private readonly prefix = 'nx.sec.';
  async get({ key }: { key: string }) {
    try {
      return { value: sessionStorage.getItem(this.prefix + key) };
    } catch {
      return { value: null };
    }
  }
  async set({ key, value }: { key: string; value: string }) {
    try {
      sessionStorage.setItem(this.prefix + key, value);
    } catch {
      /* storage unavailable (private mode) */
    }
  }
  async remove({ key }: { key: string }) {
    try {
      sessionStorage.removeItem(this.prefix + key);
    } catch {
      /* ignore */
    }
  }
  async clear() {
    try {
      Object.keys(sessionStorage)
        .filter((k) => k.startsWith(this.prefix))
        .forEach((k) => sessionStorage.removeItem(k));
    } catch {
      /* ignore */
    }
  }
}

export const SecureStore = registerPlugin<SecureStorePlugin>('NexoraSecureStore', {
  web: () => new SecureStoreWeb(),
});

/** Adapter matching supabase-js `auth.storage`, so the session lives in the Keystore. */
export const secureAuthStorage = {
  getItem: async (key: string) => (await SecureStore.get({ key })).value,
  setItem: (key: string, value: string) => SecureStore.set({ key, value }),
  removeItem: (key: string) => SecureStore.remove({ key }),
};
