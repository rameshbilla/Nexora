import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { environment } from '../../../environments/environment';
import { ConsentService } from '../../core/consent/consent.service';
import { DataError } from '../../core/data/data-gateway';
import { SettingsService } from '../../core/settings/settings.service';
import { ConsentType } from '../../shared/models/domain';
import { LogoComponent } from '../../shared/ui/logo.component';

/**
 * Prominent disclosure and consent (Google Play User Data policy, India DPDP Act).
 * Terms and Privacy are required. AI processing is optional: declining keeps rules-based
 * categorisation and manual entry working.
 */
@Component({
  selector: 'nx-consent',
  imports: [IonContent, IonIcon, FormsModule, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <main class="nx-page wrap">
        <nx-logo [size]="28" />
        <h1 class="nx-title">Before you start</h1>
        <p class="nx-muted">Nexora handles sensitive financial information. Here is exactly what we do with it.</p>

        <section class="nx-card points">
          <div><ion-icon name="lock-closed-outline"></ion-icon><p><b>Your data is private to you.</b> It is encrypted on your phone and in transit, and our database only lets your account read your records.</p></div>
          <div><ion-icon name="eye-off-outline"></ion-icon><p><b>We never store</b> UPI PINs, card CVVs, banking or email passwords. OTPs are deleted after 48 hours.</p></div>
          <div><ion-icon name="ban-outline"></ion-icon><p><b>No ads, no selling.</b> Your financial data is never used for advertising.</p></div>
          <div><ion-icon name="trash-outline"></ion-icon><p><b>You stay in control.</b> Export or delete everything at any time from Profile → Privacy &amp; Security.</p></div>
        </section>

        <label class="check">
          <input type="checkbox" [(ngModel)]="terms" name="terms" />
          <span>I agree to the <a [href]="privacyUrl" target="_blank" rel="noopener">Terms of Service</a> and <a [href]="privacyUrl" target="_blank" rel="noopener">Privacy Policy</a>. <em>Required</em></span>
        </label>

        <section class="nx-card ai">
          <h2><ion-icon name="sparkles"></ion-icon> AI processing (optional)</h2>
          <p>To sort messages and read bills, transactions and policy documents, Nexora sends <b>the minimum text needed</b> to Anthropic's Claude AI through our secure servers. Card numbers, account numbers, OTPs, phone numbers and email addresses are removed first. Anthropic processes it to give us the result and does not use it to train models.</p>
          <label class="check">
            <input type="checkbox" [(ngModel)]="ai" name="ai" />
            <span>Allow AI processing. Without it, Nexora uses on-device rules and manual entry.</span>
          </label>
        </section>

        @if (error()) {
          <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
        }
        <button class="nx-btn" type="button" [disabled]="!terms || busy()" (click)="continue()">{{ busy() ? 'Saving…' : 'Continue' }}</button>
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { max-width: 480px; margin: 0 auto; padding-top: calc(28px + env(safe-area-inset-top, 0px)); }
    .points { display: flex; flex-direction: column; gap: 14px; }
    .points div { display: flex; gap: 12px; align-items: flex-start; }
    .points ion-icon { font-size: 22px; color: var(--nx-primary); flex: none; margin-top: 2px; }
    .points p, .ai p { margin: 0; font-size: 14px; line-height: 1.5; }
    .ai { display: flex; flex-direction: column; gap: 12px; }
    .ai h2 { font-family: var(--nx-font-display); font-size: 16px; margin: 0; display: flex; gap: 8px; align-items: center; }
    .ai h2 ion-icon { color: var(--nx-primary); }
    .check { display: flex; gap: 12px; align-items: flex-start; font-size: 14px; line-height: 1.45; }
    .check input { width: 20px; height: 20px; accent-color: var(--nx-primary); flex: none; margin-top: 1px; }
    .check a { color: var(--nx-primary); }
    .check em { color: var(--nx-muted); font-style: normal; font-size: 12px; }
  `,
})
export class ConsentPage {
  private readonly consent = inject(ConsentService);
  private readonly settings = inject(SettingsService);
  private readonly router = inject(Router);
  readonly privacyUrl = environment.privacyPolicyUrl;
  terms = false;
  ai = true;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async continue(): Promise<void> {
    if (!this.terms) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const types: ConsentType[] = ['terms', 'privacy'];
      if (this.ai) types.push('ai_processing');
      await this.consent.grant(types);
      await this.settings.update({ ai_enabled: this.ai }).catch(() => undefined);
      await this.router.navigateByUrl('/tabs/home', { replaceUrl: true });
    } catch (e) {
      console.error('Saving consents failed', e);
      if (e instanceof DataError && e.code !== 'server') {
        this.error.set(e.message);
      } else {
        const code = (e as { cause?: { code?: string } })?.cause?.code;
        this.error.set(`Could not save your choices. Please try again.${code ? ` (error ${code})` : ''}`);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
