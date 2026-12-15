import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AdminApi } from '../core/api';
import { ROLE_LABELS } from '../core/permissions';
import { errorText } from '../core/ui';

interface SetupInfo {
  purpose: 'invite' | 'reset';
  email: string;
  full_name: string;
  role: keyof typeof ROLE_LABELS;
  expires_at: string;
  totp_secret: string;
  otpauth_uri: string;
}

/**
 * Invite and reset links (/setup#token): choose a password and enrol the authenticator app.
 * The token is read from the URL fragment, which browsers never send to a server, and then
 * removed from the address bar.
 */
@Component({
  selector: 'ax-setup',
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-card.scss',
  styles: `.secret { display: block; padding: 10px; border-radius: 10px; background: var(--nx-surface-2); letter-spacing: .12em; text-align: center; margin: 6px 0 10px; user-select: all; }
           ol { padding-left: 18px; margin: 0 0 14px; font-size: 13.5px; } li { margin-bottom: 6px; }`,
  template: `
    <div class="card">
      <div class="brand"><img src="brand/nexora-mark.png" alt="" width="36" height="36" /> Nexora Admin</div>
      @if (done()) {
        <h1>You're all set</h1>
        <p class="lead">Sign in as {{ info()?.email }} with your new password and an authenticator code.</p>
        <a class="btn" routerLink="/login">Go to sign in</a>
      } @else if (info(); as i) {
        <h1>{{ i.purpose === 'invite' ? 'Welcome to Nexora Admin' : 'Reset your access' }}</h1>
        <p class="lead">{{ i.full_name || i.email }} · {{ roleLabel() }}. This link works once.</p>
        <ol>
          <li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) and add an account with a setup key:
            <code class="secret mono">{{ grouped() }}</code>
            <span class="small muted">Account: {{ i.email }} · Time-based. On a phone, <a [href]="i.otpauth_uri">open it in your authenticator</a>.</span>
          </li>
          <li>Choose a password: at least 12 characters, mixing three of lowercase, uppercase, digits and symbols.</li>
        </ol>
        <form (ngSubmit)="submit()" novalidate>
          <input type="email" name="username" autocomplete="username" [value]="i.email" hidden />
          <label class="field"><span>New password</span><input name="pw" type="password" autocomplete="new-password" minlength="12" maxlength="128" required [(ngModel)]="password" /></label>
          <label class="field"><span>Repeat password</span><input name="pw2" type="password" autocomplete="new-password" maxlength="128" required [(ngModel)]="password2" /></label>
          <label class="field"><span>Code from the authenticator app</span><input class="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required [(ngModel)]="code" /></label>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <button class="btn" type="submit" [disabled]="busy() || code.length !== 6 || password.length < 12">{{ busy() ? 'Saving…' : 'Finish setup' }}</button>
        </form>
      } @else {
        <h1>Set up access</h1>
        @if (error()) { <p class="err" role="alert">{{ error() }}</p> } @else { <p class="lead">Checking your link…</p> }
        <a class="btn ghost" routerLink="/login">Back to sign in</a>
      }
    </div>
  `,
})
export class SetupPage implements OnInit {
  private readonly api = inject(AdminApi);
  private token = '';
  protected password = '';
  protected password2 = '';
  protected code = '';
  protected readonly info = signal<SetupInfo | null>(null);
  protected readonly busy = signal(false);
  protected readonly done = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly grouped = computed(() => this.info()?.totp_secret.match(/.{1,4}/g)?.join(' ') ?? '');
  protected readonly roleLabel = computed(() => (this.info() ? ROLE_LABELS[this.info()!.role] : ''));

  async ngOnInit(): Promise<void> {
    this.token = decodeURIComponent(location.hash.slice(1));
    history.replaceState(null, '', location.pathname);
    if (!this.token) return this.error.set('This link is missing its code. Open the full link you were sent.');
    try {
      this.info.set(await this.api.call<SetupInfo>('auth.setup_info', { token: this.token }, null));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  protected async submit(): Promise<void> {
    if (this.password !== this.password2) return this.error.set('The two passwords do not match.');
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.call('auth.setup_complete', { token: this.token, password: this.password, code: this.code.trim() }, null);
      this.password = this.password2 = this.code = '';
      this.done.set(true);
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
