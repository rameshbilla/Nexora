import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { SessionBootstrapService } from '../../core/startup/session-bootstrap.service';
import { AvatarComponent } from '../../shared/ui/avatar.component';

interface Item {
  icon: string;
  label: string;
  link: string;
}

@Component({
  selector: 'nx-profile',
  imports: [IonContent, IonIcon, RouterLink, AvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <header class="nx-header">
        <h1 class="nx-title">Profile &amp; Settings</h1>
        <a class="nx-icon-btn" routerLink="/settings/app" aria-label="App settings"><ion-icon name="settings-outline"></ion-icon></a>
      </header>
      <main class="nx-page">
        <section class="me">
          <nx-avatar [name]="auth.profile()?.full_name ?? ''" [size]="80" />
          <div>
            <h2>{{ auth.profile()?.full_name ?? 'Your profile' }}</h2>
            <p class="nx-muted">{{ auth.profile()?.email || auth.profile()?.phone || auth.session()?.email || auth.session()?.phone }}</p>
            @if (auth.profile()?.plan === 'premium') {
              <span class="nx-pill info"><ion-icon name="diamond"></ion-icon> Premium</span>
            } @else {
              <span class="nx-pill info">Free plan</span>
            }
          </div>
        </section>

        <nav class="nx-settings-list" aria-label="Settings">
          @for (i of items; track i.link) {
            <a [routerLink]="i.link"><ion-icon class="lead-icon" [name]="i.icon"></ion-icon><span>{{ i.label }}</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          }
        </nav>

        @if (confirming()) {
          <div class="nx-card" role="alertdialog" aria-label="Confirm sign out">
            <p>Sign out of Nexora? Data stored on this phone is removed; everything stays safe in your account.</p>
            <p class="nx-due"><b>Saved passwords and card details are kept only on this phone and will be deleted.</b></p>
            <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="signOut()">Sign Out</button><button class="nx-btn outline" type="button" (click)="confirming.set(false)">Cancel</button></div>
          </div>
        } @else {
          <button class="nx-btn danger" type="button" (click)="confirming.set(true)">Sign Out</button>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .me { display: flex; gap: 18px; align-items: center; padding: 8px 4px; }
    .me h2 { font-family: var(--nx-font-display); font-size: 19px; margin: 0; }
    .me p { margin: 2px 0 8px; font-size: 13.5px; }
    .nx-card p { margin: 0 0 12px; }
  `,
})
export class ProfilePage {
  readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SessionBootstrapService);
  readonly confirming = signal(false);
  readonly items: Item[] = [
    { icon: 'wallet-outline', label: 'My Accounts', link: '/settings/accounts' },
    { icon: 'notifications-outline', label: 'Notifications', link: '/settings/notifications' },
    { icon: 'shield-checkmark-outline', label: 'Privacy & Security', link: '/settings/privacy' },
    { icon: 'key-outline', label: 'Passwords', link: '/settings/passwords' },
    { icon: 'pricetags-outline', label: 'Categories', link: '/finance/categories' },
    { icon: 'download-outline', label: 'Data & Export', link: '/settings/data' },
    { icon: 'document-lock-outline', label: 'Personal Vault', link: '/vault' },
    { icon: 'shield-half-outline', label: 'Warranties', link: '/warranties' },
    { icon: 'folder-open-outline', label: 'Documents', link: '/documents' },
    { icon: 'document-text-outline', label: 'Notes', link: '/notes' },
    { icon: 'settings-outline', label: 'App Settings', link: '/settings/app' },
    { icon: 'help-circle-outline', label: 'Help & Support', link: '/settings/help' },
    { icon: 'information-circle-outline', label: 'About Nexora', link: '/settings/about' },
  ];

  async signOut(): Promise<void> {
    this.bootstrap.reset();
    await this.auth.signOut();
  }
}
