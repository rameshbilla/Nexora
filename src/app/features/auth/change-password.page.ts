import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { LogoComponent } from '../../shared/ui/logo.component';
import { errorText, matches, strongPassword } from '../../shared/validators/validators';

/**
 * Change password. Forced (no way back into the app) while the account still has the default
 * password the super admin gave it; otherwise reached from Profile by any user.
 */
@Component({
  selector: 'nx-change-password',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      @if (!forced) { <nx-back-header title="Change password" fallback="/tabs/profile" /> }
      <main class="nx-page wrap">
        @if (forced) {
          <nx-logo [size]="32" />
          <div>
            <h1 class="nx-title">Set your password</h1>
            <p class="nx-muted">You signed in with the default password from your admin. Choose your own password to continue.</p>
          </div>
        }
        @if (error()) {
          <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
        }
        <form class="nx-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="nx-field">
            <label for="cp-current">{{ forced ? 'Default password' : 'Current password' }}</label>
            <input id="cp-current" [type]="show() ? 'text' : 'password'" formControlName="current" autocomplete="current-password" />
            @if (err('current', 'Current password'); as e) { <span class="err">{{ e }}</span> }
          </div>
          <div class="nx-field">
            <label for="cp-new">New password</label>
            <input id="cp-new" [type]="show() ? 'text' : 'password'" formControlName="password" autocomplete="new-password" />
            @if (err('password', 'New password'); as e) { <span class="err">{{ e }}</span> } @else { <span class="hint">At least 8 characters with letters and numbers.</span> }
          </div>
          <div class="nx-field">
            <label for="cp-confirm">Confirm new password</label>
            <input id="cp-confirm" [type]="show() ? 'text' : 'password'" formControlName="confirm" autocomplete="new-password" />
            @if (err('confirm', 'Confirm password'); as e) { <span class="err">{{ e }}</span> }
          </div>
          <label class="show"><input type="checkbox" [checked]="show()" (change)="show.set(!show())" /> Show passwords</label>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save new password' }}</button>
          @if (forced) { <button class="nx-btn ghost" type="button" (click)="signOut()" [disabled]="busy()">Sign out</button> }
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { max-width: 420px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }
    .wrap:has(nx-logo) { padding-top: calc(32px + env(safe-area-inset-top, 0px)); }
    .wrap p { margin: 4px 0 0; }
    .hint { font-size: 12px; color: var(--nx-muted); }
    .show { display: flex; gap: 8px; align-items: center; font-size: 14px; color: var(--nx-muted); }
  `,
})
export class ChangePasswordPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  /** Read once: the flag clears as soon as the new password is saved. */
  readonly forced = this.auth.mustChangePassword();
  readonly busy = signal(false);
  readonly show = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = inject(NonNullableFormBuilder).group({
    current: ['', [Validators.required]],
    password: ['', [Validators.required, strongPassword]],
    confirm: ['', [Validators.required, matches('password')]],
  });

  err(name: 'current' | 'password' | 'confirm', label: string) {
    return errorText(this.form.controls[name], label);
  }

  async submit(): Promise<void> {
    this.form.controls.confirm.updateValueAndValidity();
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const { current, password } = this.form.getRawValue();
    if (current === password) {
      this.error.set('Your new password must be different from the current one.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.changePassword(current, password);
      await this.toast.show('Password changed.', 'success');
      if (this.forced) await this.router.navigateByUrl('/tabs/home', { replaceUrl: true });
      else await this.router.navigateByUrl('/tabs/profile', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not change the password.');
    } finally {
      this.busy.set(false);
    }
  }

  async signOut(): Promise<void> {
    await this.auth.signOut({ keepVaults: true });
  }
}
