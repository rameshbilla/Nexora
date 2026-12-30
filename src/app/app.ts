import { Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { App as CapApp } from '@capacitor/app';
import { IonApp, IonRouterOutlet, NavController, Platform } from '@ionic/angular';
import { AuthService } from './core/auth/auth.service';
import { registerAppIcons } from './core/icons';
import { isNative } from './core/native/platform';
import { TourComponent } from './shared/ui/tour.component';
import { AppNoticeComponent } from './shared/ui/app-notice.component';
import { AppConfigService } from './core/config/app-config.service';

/** Screens where Android back leaves the app instead of navigating. */
const EXIT_ON_BACK = /^\/(tabs\/home|welcome|lock|auth\/sign-in|onboarding\/(consent|permissions))(\?|$)/;

import { TabSwipeService } from './core/ui/tab-swipe.service';
import { CountAnimatorService } from './core/ui/count-animator.service';
import { ScrollRevealService } from './core/ui/scroll-reveal.service';
import { ScreenPrivacyService } from './core/security/screen-privacy.service';
@Component({
  selector: 'nx-root',
  imports: [IonApp, IonRouterOutlet, TourComponent, AppNoticeComponent],
  template: `
    <ion-app>
      <ion-router-outlet />
      <!-- First-visit guided tours (skippable). -->
      <nx-tour />
      <!-- Maintenance / update notices set in the Admin Console. -->
      <nx-app-notice />
    </ion-app>
  `,
})
export class App implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly platform = inject(Platform);
  private readonly router = inject(Router);
  private readonly nav = inject(NavController);
  private readonly appConfig = inject(AppConfigService);

  constructor() {
    registerAppIcons();
    // Swipe left / right on any screen with tabs to change tab.
    inject(TabSwipeService).start();
    inject(CountAnimatorService).start();
    inject(ScrollRevealService).start();
    inject(ScreenPrivacyService).start();
  }

  ngOnInit(): void {
    void this.auth.init();
    // Public configuration (works signed out); the cached copy applies until it answers.
    void this.appConfig.load();
    if (isNative()) this.handleHardwareBack();
  }

  /**
   * Android back button. Without a listener, Capacitor walks the WebView's browser history
   * (every tab switch is an entry), so back needed many presses and could reopen the lock or
   * sign-in screen. With a listener, Ionic's event fires: open dialogs and menus (priority
   * 100+) close first; this handler (above Ionic's own pop at 0, which always falls through)
   * pops one screen, or else goes Home / leaves the app.
   */
  private handleHardwareBack(): void {
    void CapApp.addListener('backButton', () => undefined);
    this.platform.backButton.subscribeWithPriority(10, async () => {
      if (await this.nav.pop()) return;
      if (EXIT_ON_BACK.test(this.router.url)) void CapApp.exitApp();
      else void this.nav.navigateBack('/tabs/home');
    });
  }
}
