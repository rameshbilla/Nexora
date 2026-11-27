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

  async register(): Promise<void> {
    // Without google-services.json, register() throws natively and kills the app.
    if (environment.useMockData || !environment.pushEnabled) return;
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt') perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return;

    await PushNotifications.addListener('registration', ({ value }) => {
      void this.sb.from('device_tokens').upsert({ fcm_token: value, platform: 'android' }, { onConflict: 'fcm_token' });
    });
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const link = (notification.data as { link?: string } | undefined)?.link;
      if (link?.startsWith('/')) this.zone.run(() => void this.router.navigateByUrl(link));
    });
    await PushNotifications.register();
  }
}
