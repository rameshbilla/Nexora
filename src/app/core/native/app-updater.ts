import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { isAndroid } from './platform';

export type UpdateStage = 'download' | 'verify' | 'install' | 'confirm';

/**
 * In-app updates on Android (sideloaded build only). Downloads the APK inside the app and hands it
 * to Android's installer. Plugin: android/app/src/smsEnabled/java/.../plugins/AppUpdaterPlugin.kt.
 */
interface AppUpdaterPlugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<{ allowed: boolean }>;
  install(options: { url: string; version: string }): Promise<{ status: 'installed' }>;
  addListener(event: 'progress', fn: (p: { stage: UpdateStage; percent: number }) => void): Promise<PluginListenerHandle>;
}

export const AppUpdater = registerPlugin<AppUpdaterPlugin>('NexoraAppUpdater');

export function inAppUpdateAvailable(): boolean {
  return isAndroid() && Capacitor.isPluginAvailable('NexoraAppUpdater');
}
