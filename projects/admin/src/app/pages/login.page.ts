import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { environment } from '../../environments/environment';
import { Session } from '../core/session';
import { errorText } from '../core/ui';

/** Separate admin sign-in: email + password, then a 6-digit authenticator code. */
@Component({
  selector: 'ax-login',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-card.scss',
  template: `
    <div class="card">
      <div class="brand"><img src="brand/nexora-mark.png" alt="" width="36" height="36" /> Nexora Admin</div>
      @if (!challenge()) {
        <h1>Sign in</h1>
        <p class="lead">For Nexora administrators. App user accounts cannot sign in here.</p>
        @if (session.signedOutReason(); as r) { <p class="notice warn" role="status">{{ r }}</p> }
        <form (ngSubmit)="submitPassword()" novalidate>
          <label class="field"><span>Work email</span>
            <input name="email" type="email" autocomplete="username" required maxlength="254" [(ngModel)]="email" autofocus />
          </label>
          <label class="field"><span>Password</span>
            <input name="password" type="password" autocomplete="current-password" required maxlength="200" [(ngModel)]="password" />
          </label>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <button class="btn" type="submit" [disabled]="busy() || !email || !password">{{ busy() ? 'Checking…' : 'Continue' }}</button>
        </form>
      } @else {
        <h1>Two-factor check</h1>
        <p class="lead">Enter the 6-digit code from your authenticator app for {{ email }}.</p>
        <form (ngSubmit)="submitCode()" novalidate>
          <label class="field"><span>Authenticator code</span>
            <input class="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required [(ngModel)]="code" autofocus />
          </label>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <button class="btn" type="submit" [disabled]="busy() || code.length !== 6">{{ busy() ? 'Verifying…' : 'Sign in' }}</button>
        </form>
        <p class="foot"><button type="button" class="link" (click)="restart()">Use a different account</button></p>
      }
      <p class="foot">Every attempt is rate limited and recorded in the audit log.</p>
      @if (dev) { <p class="foot notice">Development data: super@, admin@, support@ or content@nexora.test, any password, code 123456.</p> }
    </div>
  `,
})
export class LoginPage {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  protected readonly dev = environment.mockApi;
  protected email = '';
  protected password = '';
  protected code = '';
  protected readonly challenge = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submitPassword(): Promise<void> {
    await this.run(async () => {
      this.challenge.set(await this.session.login(this.email.trim(), this.password));
      this.password = '';
    });
  }

  protected async submitCode(): Promise<void> {
    await this.run(async () => {
      await this.session.verify(this.challenge()!, this.code.trim());
      await this.router.navigateByUrl('/', { replaceUrl: true });
    });
    this.code = '';
  }

  protected restart(): void {
    this.challenge.set(null);
    this.code = '';
    this.error.set(null);
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (e) {
      this.error.set(errorText(e));
      if (this.challenge() && /expired|start again/i.test(errorText(e))) this.challenge.set(null);
    } finally {
      this.busy.set(false);
    }
  }
}
