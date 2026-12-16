import { inject, Injectable, NgZone } from '@angular/core';
import { Router } from '@angular/router';
import { PushNotifications } from '@capacitor/push-notifications';
import { environment } from '../../../environments/environment';
import { SUPABASE } from '../supabase/supabase.client';

/**
 * Registers this device for Firebase Cloud Messaging and stores the token in
 * device_tokens (RLS: the user's own rows only). Push is used for reminders the server
 * creates; bill/EMI/renewal reminders are scheduled locally so they work offline.
 * Requires android/app/google-services.json from the Firebase console.
 */
@Injectable({ providedIn: 'root' })
export class PushRegistrationService {
  private readonly sb = inject(SUPABASE);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);
  private token: string | null = null;
  private listening = false;

  async register(): Promise<void> {
    // Without google-services.json, register() throws natively and kills the app.
    if (environment.useMockData || !environment.pushEnabled) return;
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt') perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return;

    if (!this.listening) {
      this.listening = true;
      // Chat replies, admin messages and update notices arrive on this channel.
      await PushNotifications.createChannel({ id: 'messages', name: 'Messages', description: 'Chat replies, admin messages and app updates', importance: 4, visibility: 1 }).catch(() => undefined);
      await PushNotifications.addListener('registration', ({ value }) => {
        this.token = value;
        // The token moves to whoever signed in on this phone last (see register_push_token).
        void this.sb.rpc('register_push_token', { p_token: value, p_platform: 'android' });
      });
      await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
        const link = (notification.data as { link?: string } | undefined)?.link;
        if (link?.startsWith('/')) this.zone.run(() => void this.router.navigateByUrl(link));
      });
    }
    await PushNotifications.register();
  }

  /** Before sign-out: this phone stops receiving the signed-in user's notifications. */
  async unregister(): Promise<void> {
    if (!this.token) return;
    const token = this.token;
    this.token = null;
    await this.sb.rpc('unregister_push_token', { p_token: token });
  }
}
