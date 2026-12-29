import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { environment } from '../../../environments/environment';
import { formatPhone } from '../../core/auth/identifier';
import { ToastService } from '../../core/ui/toast.service';
import { inviteText, showCode } from '../../shared/domain/customer-invite';
import { phoneDigits } from '../rentals/rental-labels';
import { AppShareService } from '../settings/app-share.service';
import { CustomerRow, CustomersService, NewInvite } from './customers.service';

const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** A new activation or password code, with the message to send. It is shown only this once. */
@Component({
  selector: 'nx-invite-card',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="nx-card box" aria-label="Link to send">
      <div class="h"><h2>{{ invite().kind === 'activate' ? 'Send the login link' : 'Send the password link' }}</h2>
        <button class="nx-icon-btn" type="button" (click)="closed.emit()" aria-label="Close"><ion-icon name="close"></ion-icon></button></div>
      <p class="code">{{ code() }}</p>
      <pre>{{ text() }}</pre>
      <div class="pt-btns">
        <a class="nx-btn sm" [href]="wa()" target="_blank" rel="noopener" (click)="shared('whatsapp')"><ion-icon name="logo-whatsapp"></ion-icon> WhatsApp</a>
        <a class="nx-btn sm outline" [href]="sms()" (click)="shared('sms')"><ion-icon name="chatbubble-outline"></ion-icon> SMS</a>
        <button class="nx-btn sm outline" type="button" (click)="share()"><ion-icon name="share-social-outline"></ion-icon> Share</button>
        <button class="nx-btn sm outline" type="button" (click)="copy()"><ion-icon name="copy-outline"></ion-icon> Copy</button>
      </div>
      <p class="nx-muted">You send this message yourself. Nexora cannot see whether it was delivered; you will see here when the customer uses the code. The code is shown only now. If you lose it, make a new link.</p>
    </section>
  `,
  styles: `
    .box { display: flex; flex-direction: column; gap: 12px; border: 1.5px solid var(--nx-primary); }
    .h { display: flex; justify-content: space-between; align-items: center; }
    h2 { font: 600 16px var(--nx-font-display); margin: 0; }
    .code { margin: 0; text-align: center; font: 700 clamp(15px, 5vw, 20px) var(--nx-font-display); letter-spacing: .04em; padding: 12px 6px; border-radius: 14px; background: var(--nx-primary-soft); color: var(--nx-ink); user-select: all; }
    pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 400 13px/1.5 var(--nx-font-body); max-height: 190px; overflow-y: auto; padding: 10px 12px; border-radius: 12px; background: var(--nx-surface-2); }
    p.nx-muted { margin: 0; font-size: 12.5px; }
  `,
})
export class InviteCardComponent {
  private readonly svc = inject(CustomersService);
  private readonly app = inject(AppShareService);
  private readonly toast = inject(ToastService);
  readonly customer = input.required<CustomerRow>();
  readonly invite = input.required<NewInvite>();
  readonly owner = input('');
  readonly closed = output<void>();

  readonly code = computed(() => showCode(this.invite().code));
  readonly text = computed(() => inviteText({
    name: this.customer().full_name, owner: this.owner(), username: this.customer().username, mobile: formatPhone(this.customer().mobile), kind: this.invite().kind, code: this.invite().code,
    expires: when.format(new Date(this.invite().expires_at)), webUrl: environment.portalUrl, apkUrl: this.app.latest()?.apk_url ?? null,
  }));
  readonly wa = computed(() => `https://wa.me/${phoneDigits(this.customer().mobile)}?text=${encodeURIComponent(this.text())}`);
  readonly sms = computed(() => `sms:${this.customer().mobile}?body=${encodeURIComponent(this.text())}`);

  constructor() {
    if (!this.app.loaded()) void this.app.load();
  }

  shared(via: 'whatsapp' | 'sms' | 'share' | 'copy'): void {
    void this.svc.markShared(this.invite().id, via);
  }

  async share(): Promise<void> {
    const r = await this.app.share('Nexora login', this.text());
    if (r) this.shared(r === 'copied' ? 'copy' : 'share');
    if (r === 'copied') await this.toast.show('Message copied', 'success');
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.text());
      this.shared('copy');
      await this.toast.show('Message copied', 'success');
    } catch {
      await this.toast.show('Could not copy. Select the text above instead.', 'error');
    }
  }
}
