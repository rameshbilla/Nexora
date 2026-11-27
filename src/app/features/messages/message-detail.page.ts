import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { parseBankAlert } from '../../shared/domain/bank-alert-parser';
import { MESSAGE_CATEGORIES, MESSAGE_CATEGORY_ORDER } from '../../shared/domain/catalog';
import { longDate } from '../../shared/domain/dates';
import { MessageCategorySlug } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from '../finance/finance.service';
import { MessagesService } from './messages.service';

@Component({
  selector: 'nx-message-detail',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Message" fallback="/tabs/messages">
        @if (msg(); as m) {
          <button class="nx-icon-btn" type="button" (click)="archive()" aria-label="Archive"><ion-icon name="archive-outline"></ion-icon></button>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (msg(); as m) {
          <article class="nx-card">
            <div class="meta">
              <span class="nx-pill info">{{ channel(m.channel) }}</span>
              <span class="nx-muted">{{ when(m.received_at) }}</span>
            </div>
            <h2>{{ m.subject }}</h2>
            <p class="from">From <b>{{ m.sender }}</b></p>
            <p class="snippet">{{ m.snippet }}</p>
            <p class="note nx-muted">Nexora keeps only this short preview. Open your mail app to read the full message.</p>
          </article>

          @if (parsed(); as p) {
            <section class="nx-card found">
              <h3><ion-icon name="sparkles"></ion-icon> Transaction found</h3>
              <p><span [class]="p.direction === 'credit' ? 'nx-in' : 'nx-out'" class="nx-amount">{{ p.direction === 'credit' ? '+' : '−' }}{{ p.amount | inr }}</span>
                @if (p.counterparty) { · {{ p.counterparty }} }</p>
              <button class="nx-btn sm" type="button" [disabled]="saving()" (click)="saveTxn()">Add to transactions</button>
            </section>
          }

          <section class="nx-card">
            <h3>Category</h3>
            <p class="nx-muted small">
              @if (m.category_source === 'user') { You set this category. }
              @else if (m.category_source === 'ai') { Sorted by AI{{ m.confidence ? ' (' + pct(m.confidence) + '% sure)' : '' }}. Change it if it's wrong. }
              @else { Sorted by rules. }
            </p>
            <div class="cats">
              @for (c of categories; track c) {
                <button type="button" [class.on]="m.category === c" (click)="reclassify(c)">{{ label(c) }}</button>
              }
            </div>
          </section>
        } @else {
          <nx-empty-state icon="mail-outline" title="Message not found" text="It may have been archived or removed." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .meta { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; }
    h2 { font-family: var(--nx-font-display); font-size: 18px; margin: 12px 0 4px; }
    h3 { font-family: var(--nx-font-display); font-size: 15px; margin: 0 0 6px; display: flex; gap: 6px; align-items: center; }
    .from { margin: 0 0 12px; color: var(--nx-muted); font-size: 13px; }
    .snippet { margin: 0; line-height: 1.55; }
    .note, .small { font-size: 12px; margin: 10px 0 0; }
    .small { margin: 0 0 10px; }
    .found { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
    .found h3 ion-icon { color: var(--nx-primary); }
    .found p { margin: 0; }
    .cats { display: flex; flex-wrap: wrap; gap: 8px; }
    .cats button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .cats button.on { background: var(--nx-primary); color: var(--nx-primary-contrast); border-color: var(--nx-primary); }
  `,
})
export class MessageDetailPage implements OnInit {
  private readonly svc = inject(MessagesService);
  private readonly finance = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  readonly msg = computed(() => this.svc.byId(this.id()));
  readonly parsed = computed(() => {
    const m = this.msg();
    return m && (m.category === 'banking' || m.category === 'transactions') ? parseBankAlert(`${m.subject} ${m.snippet}`) : null;
  });
  readonly categories = MESSAGE_CATEGORY_ORDER.filter((c) => c !== 'otp');
  readonly saving = signal(false);

  constructor() {
    effect(() => {
      const m = this.msg();
      if (m && !m.is_read) void this.svc.markRead(m);
    });
  }

  ngOnInit(): void {
    void this.svc.load();
    void this.finance.load();
  }

  label(c: MessageCategorySlug) {
    return MESSAGE_CATEGORIES[c].label;
  }
  channel(c: 'email' | 'sms' | 'shared') {
    return this.svc.channelLabel(c);
  }
  when(iso: string) {
    return longDate(iso);
  }
  pct(c: number) {
    return Math.round(c * 100);
  }

  async reclassify(c: MessageCategorySlug): Promise<void> {
    const m = this.msg();
    if (!m || m.category === c) return;
    try {
      await this.svc.reclassify(m, c);
      await this.toast.show(`Moved to ${this.label(c)}`, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async archive(): Promise<void> {
    const m = this.msg();
    if (!m) return;
    try {
      await this.svc.archive(m);
      await this.toast.show('Archived', 'success');
      await this.router.navigateByUrl('/tabs/messages');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async saveTxn(): Promise<void> {
    const p = this.parsed();
    if (!p) return;
    this.saving.set(true);
    try {
      const t = await this.finance.saveParsed(p);
      await this.toast.show(t.status === 'confirmed' ? 'Transaction added' : 'Added to Review for a quick check', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.saving.set(false);
    }
  }
}
