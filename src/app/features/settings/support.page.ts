import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { ShortDatePipe } from '../../shared/ui/pipes';
import { STATUS_LABELS, SupportGrant, SupportService, SupportTicket, TICKET_CATEGORIES } from './support.service';

/** Contact support, follow requests, and give or withdraw support access. */
@Component({
  selector: 'nx-support',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, ErrorStateComponent, SkeletonListComponent, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Contact support" fallback="/settings/help" />
      <main class="nx-page">
        @if (error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load()">Retry</button></nx-error-state>
        }

        @if (composing()) {
          <form class="nx-card nx-form" (submit)="$event.preventDefault(); submit()">
            <h2>New request</h2>
            <div class="nx-field">
              <label for="t-cat">Topic</label>
              <select id="t-cat" [value]="category()" (change)="category.set($any($event.target).value)">
                @for (c of categories; track c.value) { <option [value]="c.value">{{ c.label }}</option> }
              </select>
            </div>
            <div class="nx-field">
              <label for="t-sub">Subject</label>
              <input id="t-sub" maxlength="140" [value]="subject()" (input)="subject.set($any($event.target).value)" placeholder="A few words about the problem" />
            </div>
            <div class="nx-field">
              <label for="t-desc">Details</label>
              <textarea id="t-desc" rows="5" maxlength="5000" [value]="description()" (input)="description.set($any($event.target).value)"
                placeholder="What happened, and what did you expect?"></textarea>
            </div>
            <p class="nx-muted small">Please don't include passwords, PINs, OTPs or full card or account numbers.</p>
            <div class="nx-grid-2">
              <button class="nx-btn" type="submit" [disabled]="busy() || subject().trim().length < 3">{{ busy() ? 'Sending…' : 'Send' }}</button>
              <button class="nx-btn outline" type="button" (click)="composing.set(false)">Cancel</button>
            </div>
          </form>
        } @else {
          <button class="nx-btn" type="button" (click)="composing.set(true)"><ion-icon name="add" aria-hidden="true"></ion-icon> New request</button>
        }

        <div class="nx-section-head"><h2>My requests</h2></div>
        @if (loading()) {
          <nx-skeleton-list [count]="2" />
        } @else {
          <div class="nx-list">
            @for (t of tickets(); track t.id) {
              <a class="nx-row" [routerLink]="['/settings/support', t.id]">
                <span class="body">
                  <span class="title">#{{ t.number }} · {{ t.subject }}</span>
                  <span class="sub nx-muted">Opened {{ t.created_at | shortDate }}</span>
                </span>
                <span class="nx-pill" [class]="'nx-pill ' + tone(t.status)">{{ statusLabel(t.status) }}</span>
              </a>
            } @empty {
              <p class="nx-muted empty">No requests yet.</p>
            }
          </div>
        }

        <div class="nx-section-head"><h2>Support access</h2></div>
        <section class="nx-card access">
          <p>
            Let the support team see <b>diagnostics</b> about your account for a limited time: how many records
            each feature holds, sync and device status. They never see amounts, balances, messages, notes or documents.
          </p>
          @if (grant(); as g) {
            <p class="nx-banner ok"><ion-icon name="shield-checkmark-outline" aria-hidden="true"></ion-icon> Access allowed until {{ until(g) }}</p>
            <button class="nx-btn outline" type="button" [disabled]="busy()" (click)="revoke(g)">Withdraw access now</button>
          } @else {
            <p class="nx-muted small">Support access is off.</p>
            <div class="nx-grid-2">
              <button class="nx-btn outline" type="button" [disabled]="busy()" (click)="allow(24)">Allow for 24 hours</button>
              <button class="nx-btn outline" type="button" [disabled]="busy()" (click)="allow(72)">Allow for 3 days</button>
            </div>
          }
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font-family: var(--nx-font-display); font-size: 17px; margin: 0 0 4px; }
    .nx-form { display: flex; flex-direction: column; gap: 12px; }
    textarea, select { width: 100%; }
    .small { font-size: 12px; margin: 0; }
    .nx-btn ion-icon { vertical-align: -2px; }
    .body { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .title { font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sub { font-size: 12px; }
    .empty { font-size: 13.5px; margin: 0; }
    .access { display: flex; flex-direction: column; gap: 10px; }
    .access p { margin: 0; font-size: 13.5px; line-height: 1.5; }
  `,
})
export class SupportPage implements OnInit {
  private readonly svc = inject(SupportService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly categories = TICKET_CATEGORIES;

  readonly tickets = signal<SupportTicket[]>([]);
  readonly grant = signal<SupportGrant | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly composing = signal(false);
  readonly category = signal<string>('other');
  readonly subject = signal('');
  readonly description = signal('');

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [t, g] = await Promise.all([this.svc.tickets(), this.svc.activeGrant()]);
      this.tickets.set(t);
      this.grant.set(g);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load your requests.');
    } finally {
      this.loading.set(false);
    }
  }

  async submit(): Promise<void> {
    if (this.subject().trim().length < 3) return;
    this.busy.set(true);
    try {
      const t = await this.svc.create({ subject: this.subject(), description: this.description(), category: this.category() });
      this.composing.set(false);
      this.subject.set('');
      this.description.set('');
      await this.toast.show(`Request #${t.number} sent. We'll reply here.`, 'success');
      void this.router.navigate(['/settings/support', t.id]);
    } catch (e) {
      await this.toast.error(e, 'Could not send your request. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }

  async allow(hours: number): Promise<void> {
    this.busy.set(true);
    try {
      this.grant.set(await this.svc.grant(hours));
      await this.toast.show('Support can see diagnostics until the time shown.', 'success');
    } catch (e) {
      await this.toast.error(e, 'Could not change support access.');
    } finally {
      this.busy.set(false);
    }
  }

  async revoke(g: SupportGrant): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.revoke(g.id);
      this.grant.set(null);
      await this.toast.show('Support access withdrawn.', 'success');
    } catch (e) {
      await this.toast.error(e, 'Could not change support access.');
    } finally {
      this.busy.set(false);
    }
  }

  statusLabel(s: SupportTicket['status']): string {
    return STATUS_LABELS[s] ?? s;
  }

  tone(s: SupportTicket['status']): string {
    return s === 'waiting_user' ? 'warn' : s === 'resolved' || s === 'closed' ? 'ok' : 'info';
  }

  until(g: SupportGrant): string {
    return new Date(g.expires_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }
}
