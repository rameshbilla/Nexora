import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataError } from '../../core/data/data-gateway';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { AdminService } from './admin.service';

@Component({
  selector: 'nx-admin-login',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Admin console" fallback="/auth/sign-in" />
      <main class="nx-page wrap">
        <div class="intro">
          <span class="nx-tile violet big"><ion-icon name="shield-checkmark-outline"></ion-icon></span>
          <h1 class="nx-title">Admin sign in</h1>
          <p class="nx-muted">For Nexora administrators only. Every sign-in attempt is rate limited.</p>
        </div>
        <form class="nx-card nx-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="nx-field">
            <label for="ad-user">Username</label>
            <input id="ad-user" formControlName="username" type="email" autocomplete="username" autocapitalize="off" spellcheck="false" />
          </div>
          <div class="nx-field">
            <label for="ad-pass">Password</label>
            <div class="pw">
              <input id="ad-pass" formControlName="password" [type]="show() ? 'text' : 'password'" autocomplete="current-password" />
              <button type="button" class="nx-icon-btn" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'"><ion-icon [name]="show() ? 'eye-off-outline' : 'eye-outline'"></ion-icon></button>
            </div>
          </div>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy() || form.invalid">{{ busy() ? 'Signing in…' : 'Sign in' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { max-width: 440px; margin: 0 auto; }
    .intro { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 6px; padding: 8px 0; }
    .intro p { margin: 0; font-size: 13.5px; }
    .big { width: 56px; height: 56px; font-size: 28px; }
    .pw { position: relative; }
    .pw input { width: 100%; padding-right: 48px; box-sizing: border-box; }
    .pw .nx-icon-btn { position: absolute; right: 2px; top: 50%; transform: translateY(-50%); }
    .err { color: var(--nx-danger); margin: 0; font-size: 13.5px; }
  `,
})
export class AdminLoginPage {
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly show = signal(false);
  readonly error = signal<string | null>(null);
  readonly form = inject(NonNullableFormBuilder).group({
    username: ['', [Validators.required, Validators.maxLength(200)]],
    password: ['', [Validators.required, Validators.maxLength(200)]],
  });

  async submit(): Promise<void> {
    if (this.form.invalid) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const v = this.form.getRawValue();
      await this.admin.login(v.username, v.password);
      this.form.reset();
      await this.router.navigateByUrl('/admin', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof DataError ? e.message : 'Could not sign in. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
