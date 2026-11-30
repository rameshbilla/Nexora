import { Capacitor, PermissionState, registerPlugin } from '@capacitor/core';
import { isNative } from './platform';

export interface DeviceContact {
  id: string;
  name: string;
  phones: string[];
  emails: string[];
}

/**
 * Reads the phone's contacts ON THE DEVICE so the user can pick trip members. Only the
 * contacts the user selects are saved (name plus one phone/email); the address book is never
 * uploaded. Android plugin: android/app/src/main/java/.../plugins/ContactsPlugin.kt.
 */
interface ContactsPlugin {
  checkPermissions(): Promise<{ contacts: PermissionState }>;
  requestPermissions(): Promise<{ contacts: PermissionState }>;
  list(options?: { query?: string; limit?: number }): Promise<{ contacts: DeviceContact[] }>;
}

export const Contacts = registerPlugin<ContactsPlugin>('NexoraContacts');

export function contactsAvailable(): boolean {
  return isNative() && Capacitor.isPluginAvailable('NexoraContacts');
}
