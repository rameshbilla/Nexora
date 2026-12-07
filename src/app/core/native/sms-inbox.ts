import { InjectionToken } from '@angular/core';
import { Capacitor, PermissionState, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { isNative } from './platform';

export interface DeviceSms {
  id: string;
  sender: string;
  body: string;
  /** Epoch milliseconds. */
  receivedAt: number;
}

/**
 * Reads bank SMS on the device. Implemented only in the Android `smsEnabled` flavour
 * (android/app/src/smsEnabled/.../SmsInboxPlugin.kt); in the `play` flavour and on the
 * web the plugin does not exist and `isAvailable()` is false.
 */
interface SmsInboxPlugin {
  checkPermissions(): Promise<{ sms: PermissionState }>;
  requestPermissions(): Promise<{ sms: PermissionState }>;
  readBankMessages(options: { sinceMs?: number; limit?: number; includePersonal?: boolean }): Promise<{ messages: DeviceSms[] }>;
  /** Starts the native observer that fires `smsChanged` when a new SMS arrives (app running). */
  startWatching(): Promise<{ watching: boolean }>;
  addListener(event: 'smsChanged', fn: (e: { at: number }) => void): Promise<PluginListenerHandle>;
}

export const SmsInbox = registerPlugin<SmsInboxPlugin>('NexoraSmsInbox');

/** A person (phone number), not a bank / business sender id or short code: "+919876543210", "09876543210". */
export function isPersonalSender(address: string): boolean {
  const a = address.replace(/[\s()-]/g, '');
  return /^\+?\d{7,15}$/.test(a);
}

export function smsReadingAvailable(): boolean {
  return isNative() && Capacitor.isPluginAvailable('NexoraSmsInbox');
}

export interface SmsSource {
  available(): boolean;
  plugin: SmsInboxPlugin;
}

/** Injectable access to the device SMS inbox (replaced with a fake in tests). */
export const SMS_SOURCE = new InjectionToken<SmsSource>('SMS_SOURCE', {
  providedIn: 'root',
  factory: () => ({ available: smsReadingAvailable, plugin: SmsInbox }),
});
