import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { otpTimeLeft } from '../../shared/domain/otp';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { MessagesService } from './messages.service';

@Component({
  selector: 'nx-otp',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="OTP Manager" fallback="/tabs/messages" />
      <main class="nx-page">
        <div class="nx-banner info">
          <ion-icon name="time-outline"></ion-icon>
          <span>OTPs are deleted from Nexora automatically 48 hours after they arrive. Your original SMS and emails are not touched. Never share an OTP with anyone who calls you.</span>
        </div>

        <div class="nx-segment" role="tablist" aria-label="OTP source">
          @for (f of filters; track f.id) {
            <button type="button" role="tab" [class.active]="filter() === f.id" [attr.aria-selected]="filter() === f.id" (click)="filter.set(f.id)">{{ f.label }}</button>
          }
        </div>

        <div class="nx-list">
          @for (o of shown(); track o.id) {
            <div class="nx-card otp">
              <div class="top">
                <span class="nx-tile green"><ion-icon [name]="o.channel === 'email' ? 'mail-outline' : 'chatbubble-outline'"></ion-icon></span>
                <span class="body"><b>{{ o.sender }}</b><span class="nx-muted">{{ left(o.expires_at) }}</span></span>
              </div>
              <div class="code-row">
                <span class="code" [attr.aria-label]="'Code ' + o.code.split('').join(' ')">{{ revealed() === o.id ? o.code : mask(o.code) }}</span>
                <button class="nx-btn sm outline" type="button" (click)="revealed.set(revealed() === o.id ? null : o.id)">{{ revealed() === o.id ? 'Hide' : 'Show' }}</button>
                <button class="nx-btn sm" type="button" (click)="copy(o.code)"><ion-icon name="copy-outline"></ion-icon> Copy</button>
              </div>
            </div>
          } @empty {
            <nx-empty-state icon="lock-closed-outline" title="No active OTPs" text="Codes from the last 48 hours appear here." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .otp { display: flex; flex-direction: column; gap: 12px; }
    .top { display: flex; gap: 12px; align-items: center; }
    .top .body { display: flex; flex-direction: column; font-size: 14px; }
    .top .nx-muted { font-size: 12px; }
    .code-row { display: flex; gap: 8px; align-items: center; }
    .code { flex: 1; font-family: var(--nx-font-display); font-weight: 600; font-size: 26px; letter-spacing: 0.25em; font-variant-numeric: tabular-nums; }
    .nx-btn.outline.sm { height: 34px; font-size: 13px; }
  `,
})
export class OtpPage implements OnInit {
  private readonly svc = inject(MessagesService);
  private readonly toast = inject(ToastService);
  readonly filters = [
    { id: 'all' as const, label: 'All' },
    { id: 'sms' as const, label: 'SMS' },
    { id: 'email' as const, label: 'Email' },
  ];
  readonly filter = signal<'all' | 'sms' | 'email'>('all');
  readonly revealed = signal<string | null>(null);
  private readonly tick = signal(Date.now());
  readonly shown = computed(() => {
    this.tick();
    const f = this.filter();
    return this.svc.activeOtps().filter((o) => f === 'all' || (f === 'email' ? o.channel === 'email' : o.channel !== 'email'));
  });

  constructor() {
    const t = setInterval(() => this.tick.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  ngOnInit(): void {
    void this.svc.load();
  }

  left(exp: string) {
    this.tick();
    return otpTimeLeft(exp);
  }

  mask(code: string) {
    return '•'.repeat(code.length);
  }

  async copy(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      await this.toast.show('Code copied', 'success');
    } catch {
      await this.toast.show('Could not copy. Tap Show and copy it manually.', 'error');
    }
  }
}
