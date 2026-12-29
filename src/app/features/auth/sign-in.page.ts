import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthError } from '../../core/auth/auth-backend';
import { AuthService } from '../../core/auth/auth.service';
import { AuthIdentifier, normalizeEmail, normalizePhone, normalizeUsername, usernameIdentifier } from '../../core/auth/identifier';
import { environment } from '../../../environments/environment';
import { LogoComponent } from '../../shared/ui/logo.component';

/** One field for everyone: owners and other users type their username, customers their mobile number or username. */
@Component({
  selector: 'nx-sign-in',
  imports: [IonContent, IonIcon, RouterLink, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <main class="pt-auth">
        <header class="top">
          <nx-logo [size]="32" />
          <h1>Welcome back</h1>
          <p>Sign in to your Nexora account</p>
        </header>

        <form class="nx-card box" (submit)="$event.preventDefault(); submit()" novalidate>
          @if (error()) {
            <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
          }
          <div class="nx-field">
            <label for="si-user">Mobile number or username</label>
            <div class="in">
              <ion-icon name="person-outline" aria-hidden="true"></ion-icon>
              <input id="si-user" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" [value]="login()" (input)="login.set($any($event.target).value)" />
            </div>
          </div>
          <div class="nx-field">
            <label for="si-password">Password</label>
            <div class="in pw">
              <ion-icon name="lock-closed-outline" aria-hidden="true"></ion-icon>
              <input id="si-password" [type]="show() ? 'text' : 'password'" autocomplete="current-password" [value]="password()" (input)="password.set($any($event.target).value)" />
              <button type="button" class="nx-icon-btn" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'">
                <ion-icon [name]="show() ? 'eye-off-outline' : 'eye-outline'"></ion-icon>
              </button>
            </div>
          </div>
          <a class="link end" routerLink="/auth/forgot-username">Forgot password?</a>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Signing in…' : 'Sign In' }}</button>
          @if (canSms()) {
            <button class="nx-btn ghost" type="button" (click)="sendCode()" [disabled]="busy()"><ion-icon name="key-outline"></ion-icon> Get a code by SMS instead</button>
          }
          <p class="pt-secure"><ion-icon name="shield-checkmark-outline" aria-hidden="true"></ion-icon> Encrypted connection. Your data is private to you.</p>
        </form>

        <section class="under">
          <p>Got an invitation from your owner or lender?</p>
          <a class="nx-btn outline" routerLink="/auth/activate"><ion-icon name="key-outline"></ion-icon> Activate my account</a>
          <a class="link" routerLink="/auth/activate">I have a code</a>
          @if (!prod) { <p>Development mode: any username and an 8+ character password opens sample data. Sample customers: kiran.tenant, ravi.kumar, sita.devi.</p> }
        </section>
      </main>
    </ion-content>
  `,
})
export class SignInPage implements OnInit {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly prod = environment.production;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly show = signal(false);
  readonly login = signal('');
  readonly password = signal('');
  /** SMS codes are only offered when the server can send them. */
  readonly canSms = computed(() => this.auth.phoneEnabled() === true && !!normalizePhone(this.login()));

  ngOnInit(): void {
    void this.auth.loadCapabilities();
  }

  async submit(): Promise<void> {
    if (this.busy()) return;
    const mobile = normalizePhone(this.login());
    const id = this.identifier();
    if (!mobile && !id) return this.error.set('Enter your mobile number or username.');
    if (!this.password()) return this.error.set('Enter your password.');
    this.busy.set(true);
    this.error.set(null);
    try {
      if (mobile) {
        try {
          await this.auth.signInMobile(mobile, this.password());
        } catch (e) {
          // A username may be all digits too.
          if (!id || !(e instanceof AuthError) || e.code !== 'invalid_credentials') throw e;
          await this.auth.signIn(id, this.password()).catch((second) => { throw second instanceof AuthError && second.code === 'invalid_credentials' ? e : second; });
        }
      } else {
        await this.auth.signIn(id!, this.password());
      }
      await this.router.navigateByUrl('/tabs/home', { replaceUrl: true });
    } catch (e) {
      if (e instanceof AuthError && e.blocked) {
        this.auth.blocked.set(e.blocked);
        this.password.set('');
        await this.router.navigateByUrl('/auth/suspended');
        return;
      }
      this.error.set(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      this.busy.set(false);
    }
  }

  private identifier(): AuthIdentifier | null {
    const email = this.login().includes('@') ? normalizeEmail(this.login()) : null;
    if (email) return { kind: 'email', value: email };
    const u = normalizeUsername(this.login());
    return u ? usernameIdentifier(u) : null;
  }

  /** Password-free sign-in with a one-time code to the mobile number of an existing account. */
  async sendCode(): Promise<void> {
    const mobile = normalizePhone(this.login());
    if (!mobile || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.sendOtp({ kind: 'phone', value: mobile }, 'login');
      await this.router.navigateByUrl('/auth/verify');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not send a code.');
    } finally {
      this.busy.set(false);
    }
  }
}
