import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { SessionBootstrapService } from '../../core/startup/session-bootstrap.service';
import { ToastService } from '../../core/ui/toast.service';
import { CustomersService } from '../customers/customers.service';
import { PortalService } from '../portal/portal.service';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { CropArea, ImageCropComponent } from '../../shared/ui/image-crop.component';
import { ProfilePhotoService } from './profile-photo.service';

interface Item {
  icon: string;
  label: string;
  link: string;
}

@Component({
  selector: 'nx-profile',
  imports: [IonContent, IonIcon, RouterLink, AvatarComponent, ImageCropComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <header class="nx-header">
        <h1 class="nx-title">Profile &amp; Settings</h1>
        <a class="nx-icon-btn" routerLink="/settings/app" aria-label="App settings"><ion-icon name="settings-outline"></ion-icon></a>
      </header>
      <main class="nx-page">
        <section class="me">
          <div class="photo">
            <button class="photo-btn" type="button" (click)="photoMenu.set(!photoMenu())" [disabled]="photo.busy()" aria-label="Change profile photo">
              <nx-avatar [name]="auth.profile()?.full_name ?? ''" [size]="80" [src]="photo.url()" />
              <span class="cam" aria-hidden="true"><ion-icon name="camera-outline"></ion-icon></span>
              @if (photo.busy()) { <span class="spin" aria-hidden="true"></span> }
            </button>
            <input #picker class="hidden" type="file" accept="image/jpeg,image/png,image/webp,image/*" (change)="picked($event)" />
          </div>
          <div>
            <h2>{{ auth.profile()?.full_name ?? 'Your profile' }}</h2>
            <p class="nx-muted">@if (auth.username(); as u) { {{ '@' + u }} } @else { {{ auth.profile()?.email || auth.profile()?.phone || auth.session()?.email || auth.session()?.phone }} }</p>
            @if (auth.profile()?.plan === 'premium') {
              <span class="nx-pill info"><ion-icon name="diamond"></ion-icon> Premium</span>
            } @else {
              <span class="nx-pill info">Free plan</span>
            }
          </div>
        </section>

        @if (photoMenu()) {
          <div class="nx-card photo-menu" role="menu" aria-label="Profile photo">
            <button class="nx-btn outline" type="button" role="menuitem" (click)="picker.click()">
              <ion-icon name="image-outline"></ion-icon> {{ photo.url() ? 'Change photo' : 'Add photo' }}
            </button>
            @if (photo.url()) {
              <button class="nx-btn danger outline" type="button" role="menuitem" (click)="removePhoto()"><ion-icon name="trash-outline"></ion-icon> Remove photo</button>
            }
            <button class="nx-btn ghost" type="button" (click)="photoMenu.set(false)">Cancel</button>
          </div>
        }

        <nav class="nx-settings-list" aria-label="Settings">
          @if (auth.superAdmin()) {
            <a routerLink="/admin"><ion-icon class="lead-icon" name="people-outline"></ion-icon><span>User management</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          }
          @if (customers.isOwner()) {
            <a routerLink="/customers"><ion-icon class="lead-icon" name="person-add-outline"></ion-icon><span>Customers</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
            <a routerLink="/chit-groups"><ion-icon class="lead-icon" name="people-outline"></ion-icon><span>Chit groups</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          }
          @if (portal.isCustomer()) {
            <a routerLink="/portal"><ion-icon class="lead-icon" name="home-outline"></ion-icon><span>{{ portal.overview().chitMember ? 'My account with my owner' : 'My rent &amp; loans' }}</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          } @else if (!customers.isOwner()) {
            <a routerLink="/portal/join"><ion-icon class="lead-icon" name="home-outline"></ion-icon><span>Use an owner's invitation</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          }
          @if (!auth.superAdmin()) {
            <a routerLink="/settings/chat"><ion-icon class="lead-icon" name="chatbubbles-outline"></ion-icon><span>Chat with admin</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          }
          <a routerLink="/account/password"><ion-icon class="lead-icon" name="lock-closed-outline"></ion-icon><span>Change password</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          @for (i of visibleItems(); track i.link) {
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
    @if (cropping(); as f) {
      <nx-image-crop [file]="f" (done)="cropped(f, $event)" (cancel)="cropping.set(null)" />
    }
  `,
  styles: `
    .me { display: flex; gap: 18px; align-items: center; padding: 8px 4px; }
    .me h2 { font-family: var(--nx-font-display); font-size: 19px; margin: 0; }
    .me p { margin: 2px 0 8px; font-size: 13.5px; }
    .nx-card p { margin: 0 0 12px; }
    .photo { position: relative; flex: none; }
    .photo-btn { position: relative; padding: 0; border: 0; background: none; border-radius: 50%; cursor: pointer; }
    .photo-btn:disabled { opacity: 0.7; }
    .cam { position: absolute; right: -2px; bottom: -2px; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: var(--nx-primary); color: #fff; box-shadow: 0 0 0 3px var(--nx-surface); font-size: 15px; }
    .spin { position: absolute; inset: 0; border-radius: 50%; border: 3px solid rgba(255, 255, 255, 0.5); border-top-color: #fff; animation: nx-spin 0.8s linear infinite; }
    @keyframes nx-spin { to { transform: rotate(360deg); } }
    .hidden { display: none; }
    .photo-menu { display: grid; gap: 8px; margin-bottom: 12px; }
    .photo-menu .nx-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
  `,
})
export class ProfilePage {
  readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SessionBootstrapService);
  readonly photo = inject(ProfilePhotoService);
  private readonly toast = inject(ToastService);
  readonly confirming = signal(false);
  readonly photoMenu = signal(false);
  /** The picked image while the crop step is open. */
  readonly cropping = signal<File | null>(null);

  async picked(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // picking the same file again still fires (change)
    if (!file) return;
    this.photoMenu.set(false);
    if (!file.type.startsWith('image/')) {
      await this.toast.show('Pick an image file (JPG, PNG or WebP).', 'error');
      return;
    }
    // Let the user choose the part of the photo to keep first.
    this.cropping.set(file);
  }

  async cropped(file: File, area: CropArea): Promise<void> {
    this.cropping.set(null);
    try {
      await this.photo.set(file, area);
      await this.toast.show('Profile photo saved', 'success');
    } catch (e) {
      await this.toast.error(e, 'Could not save the photo. Please try again.');
    }
  }

  async removePhoto(): Promise<void> {
    this.photoMenu.set(false);
    try {
      await this.photo.remove();
      await this.toast.show('Profile photo removed', 'info');
    } catch (e) {
      await this.toast.error(e, 'Could not remove the photo. Please try again.');
    }
  }
  readonly customers = inject(CustomersService);
  readonly portal = inject(PortalService);

  /** The super admin answers support requests (User management → Support), so does not see "Help & Support". */
  readonly visibleItems = computed(() => (this.auth.superAdmin() ? this.items.filter((i) => i.link !== '/settings/help') : this.items));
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
    { icon: 'grid-outline', label: 'Customise Home', link: '/settings/dashboard' },
    { icon: 'settings-outline', label: 'App Settings', link: '/settings/app' },
    { icon: 'help-circle-outline', label: 'Help & Support', link: '/settings/help' },
    { icon: 'share-social-outline', label: 'Share Nexora', link: '/settings/share-app' },
    { icon: 'information-circle-outline', label: 'About Nexora', link: '/settings/about' },
  ];

  async signOut(): Promise<void> {
    this.bootstrap.reset();
    await this.auth.signOut();
  }
}
