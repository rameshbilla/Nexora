import { PluginListenerHandle, registerPlugin, WebPlugin } from '@capacitor/core';

export interface SharedPayload {
  kind: 'text' | 'file';
  text?: string;
  /** content:// URI copied into app cache by the native side. */
  fileUri?: string;
  mimeType?: string;
  fileName?: string;
}

/**
 * Receives "Share to Nexora" intents (ACTION_SEND text/plain, application/pdf, image/*).
 * This needs no SMS permission: the user chooses to share a bank SMS or a statement.
 * Native side: android/app/src/main/java/app/nexora/plugins/share/ShareIntakePlugin.kt
 */
export interface ShareIntakePlugin {
  /** Returns the payload that launched the app, if any, and clears it. */
  consume(): Promise<{ payload: SharedPayload | null }>;
  addListener(event: 'shared', cb: (p: SharedPayload) => void): Promise<PluginListenerHandle>;
}

class ShareIntakeWeb extends WebPlugin implements ShareIntakePlugin {
  async consume() {
    return { payload: null };
  }
}

export const ShareIntake = registerPlugin<ShareIntakePlugin>('NexoraShareIntake', {
  web: () => new ShareIntakeWeb(),
});
