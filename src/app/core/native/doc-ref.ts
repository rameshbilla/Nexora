import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNative } from './platform';

/**
 * Personal Vault bridge to Android's document picker. Keeps references to the user's own
 * files (content URIs); files are never copied, moved, renamed, changed or deleted.
 * Android plugin: android/app/src/main/java/app/nexora/android/plugins/DocumentRefPlugin.kt
 */
export type RefStatus = 'available' | 'permission_required' | 'unavailable' | 'no_viewer';

export interface PickedRef {
  uri: string;
  authority: string;
  provider: 'gallery' | 'files' | 'downloads' | 'camera' | 'google_drive' | 'onedrive' | 'dropbox' | 'other_provider';
  name: string | null;
  size: number | null;
  mimeType: string | null;
  /** The provider granted lasting access (survives app restarts). */
  persisted: boolean;
}

interface DocRefPlugin {
  pick(options: { source: 'files' | 'gallery'; multiple?: boolean }): Promise<{ items: PickedRef[] }>;
  capture(): Promise<{ items: PickedRef[] }>;
  open(options: { uri: string; mimeType?: string }): Promise<{ status: RefStatus }>;
  check(options: { uri: string }): Promise<{ status: RefStatus }>;
  /** Share sheet with the original files (read grant only, no copies) and optional text. */
  share(options: { uris: string[]; text?: string; title?: string }): Promise<{ shared: number; skipped: number }>;
  /** Readable place of the file on this phone, worked out on the phone; never stored or sent. */
  locate(options: { uri: string }): Promise<{ path: string | null }>;
  release(options: { uri: string }): Promise<void>;
  device(): Promise<{ label: string; sdk: number }>;
}

export const DocRef = registerPlugin<DocRefPlugin>('NexoraDocRef');

/** Phone file references work only in the Android app. */
export function docRefAvailable(): boolean {
  return isNative() && Capacitor.isPluginAvailable('NexoraDocRef');
}
