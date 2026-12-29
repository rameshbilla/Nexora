import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { usernameIdentifier } from '../../core/auth/identifier';
import { DataGateway } from '../../core/data/data-gateway';
import { readCode } from '../../shared/domain/customer-invite';
import { LogoComponent } from '../../shared/ui/logo.component';
import { ShortDatePipe } from '../../shared/ui/pipes';

interface Invitation { kind: 'activate' | 'reset'; name: string; username: string; owner: string; expires_at: string }

/** An owner's activation or password link: the customer enters the code, then chooses a password. */
@Component({
  selector: 'nx-activate',
  imports: [IonContent, IonIcon, RouterLink, LogoComponent, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <main class="pt-auth">
        <header class="top">
          <nx-logo [size]="32" />
          <h1>{{ inv()?.kind === 'reset' ? 'Set a new password' : 'Activate your account' }}</h1>
          <p>{{ inv() ? 'Choose a password only you know' : 'Enter the code your owner or lender sent you' }}</p>
        </header>

        <form class="nx-card box" (submit)="$event.preventDefault(); inv() ? save() : check()" novalidate>
          @if (error()) {
            <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
          }
          @if (inv(); as i) {
            <dl class="nx-kv wide">
              <dt>Name</dt><dd>{{ i.name }}</dd>
              <dt>Username</dt><dd>{{ i.username }}</dd>
              @if (i.owner) { <dt>From</dt><dd>{{ i.owner }}</dd> }
              <dt>Valid until</dt><dd>{{ i.expires_at.slice(0, 10) | shortDate }}</dd>
            </dl>
            <div class="nx-field">
              <label for="ac-pw">New password</label>
              <div class="in pw">
                <ion-icon name="lock-closed-outline" aria-hidden="true"></ion-icon>
                <input id="ac-pw" [type]="show() ? 'text' : 'password'" autocomplete="new-password" maxlength="72" [value]="password()" (input)="password.set($any($event.target).value)" />
                <button type="button" class="nx-icon-btn" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'"><ion-icon [name]="show() ? 'eye-off-outline' : 'eye-outline'"></ion-icon></button>
              </div>
              <span class="hint">At least 8 characters with letters and numbers.</span>
            </div>
            <div class="nx-field">
              <label for="ac-pw2">Type it again</label>
              <div class="in"><ion-icon name="lock-closed-outline" aria-hidden="true"></ion-icon>
                <input id="ac-pw2" [type]="show() ? 'text' : 'password'" autocomplete="new-password" maxlength="72" [value]="again()" (input)="again.set($any($event.target).value)" /></div>
            </div>
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : i.kind === 'reset' ? 'Save password' : 'Activate and sign in' }}</button>
          } @else {
            <div class="nx-field">
              <label for="ac-code">Code</label>
              <input id="ac-code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH-JKLM-NPQR" [value]="text()" (input)="text.set($any($event.target).value)" />
              <span class="hint">You can paste the whole message or link.</span>
            </div>
            <button class="nx-btn" type="submit" [disabled]="busy() || !code()">{{ busy() ? 'Checking…' : 'Continue' }}</button>
          }
          <p class="pt-secure"><ion-icon name="shield-checkmark-outline" aria-hidden="true"></ion-icon> The code works once. Nexora never asks you to share it.</p>
        </form>
        <section class="under"><a class="link" routerLink="/auth/sign-in">Back to Sign In</a></section>
      </main>
    </ion-content>
  `,
})
export class ActivatePage implements OnInit {
  private readonly gw = inject(DataGateway);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly text = signal('');
  readonly code = computed(() => readCode(this.text()));
  readonly inv = signal<Invitation | null>(null);
  readonly password = signal('');
  readonly again = signal('');
  readonly show = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    const given = (history.state as { code?: string } | null)?.code;
    if (given && readCode(given)) {
      this.text.set(given);
      void this.check();
    }
  }

  async check(): Promise<void> {
    const code = this.code();
    if (this.busy()) return;
    if (!code) return this.error.set('Enter the 16-character code from your message.');
    await this.run(async () => this.inv.set(await this.gw.invoke<Invitation>('customer-access', { action: 'inspect', code })));
  }

  async save(): Promise<void> {
    const p = this.password();
    if (this.busy()) return;
    if (p.length < 8 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) return this.error.set('Use at least 8 characters with letters and numbers.');
    if (p !== this.again()) return this.error.set('The two passwords do not match.');
    await this.run(async () => {
      const { username } = await this.gw.invoke<{ username: string }>('customer-access', { action: 'activate', code: this.code(), password: p });
      // The code is used up now: if only the sign-in fails, the customer signs in by hand.
      const ok = await this.auth.signIn(usernameIdentifier(username), p).then(() => true, () => false);
      await this.router.navigateByUrl(ok ? '/tabs/home' : '/auth/sign-in', { replaceUrl: true });
    });
  }

  private async run(job: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await job();
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
