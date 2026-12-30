import { effect, inject, Injectable, InjectionToken, Injector } from '@angular/core';
import { registerPlugin } from '@capacitor/core';
import { AuthService } from '../auth/auth.service';
import { isAndroid, isNative } from '../native/platform';

/** Implemented by android/.../plugins/ScreenPrivacyPlugin.kt. */
export interface ScreenPrivacyPlugin {
  setScreenshots(options: { allowed: boolean }): Promise<void>;
}

const plugin = registerPlugin<ScreenPrivacyPlugin>('NexoraScreenPrivacy');

export const SCREEN_PRIVACY = new InjectionToken<ScreenPrivacyPlugin | null>('SCREEN_PRIVACY', {
  providedIn: 'root',
  // Wrapped: a Capacitor plugin proxy answers any property, so it must not be handed out bare.
  factory: () => (isNative() && isAndroid() ? { setScreenshots: (o) => plugin.setScreenshots(o) } : null),
});

/**
 * Screenshots are blocked on every screen, except while a super admin is signed in. The role
 * comes from the server's session, and signing out or switching account blocks them again.
 */
@Injectable({ providedIn: 'root' })
export class ScreenPrivacyService {
  private readonly auth = inject(AuthService);
  private readonly native = inject(SCREEN_PRIVACY);
  private readonly injector = inject(Injector);

  start(): void {
    const native = this.native;
    if (!native) return;
    effect(() => void native.setScreenshots({ allowed: this.auth.superAdmin() }).catch(() => undefined), { injector: this.injector });
  }
}
