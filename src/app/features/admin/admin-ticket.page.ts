import { ChangeDetectionStrategy, Component, computed, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { IonContent } from '@ionic/angular';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { CHAT_SUBJECT, STATUS_LABELS, TICKET_CATEGORIES, TicketStatus } from '../settings/support.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';

interface AdminTicket {
  id: string;
  number: number;
  subject: string;
  description: string;
  category: string;
  status: TicketStatus;
  created_at: string;
  who: string;
}

interface AdminTicketEvent {
  id: number;
  at: string;
  author_type: 'user' | 'admin' | 'system';
  kind: string;
  body: string;
  internal: boolean;
  to_value: string | null;
}

/**
 * The super admin's view of one support request (opened from the notification bell or the
 * Support tab): the conversation, a reply box and the status actions. The user is notified of
 * every reply and when the request is resolved or closed.
 */
@Component({
  selector: 'nx-admin-ticket',
  imports: [IonContent, BackHeaderComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="ticket() ? (isChat() ? 'Chat · ' + ticket()!.who : 'Request #' + ticket()!.number) : 'Support request'" fallback="/admin" />
      <main class="nx-page">
        @if (error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load()">Retry</button></nx-error-state>
        } @else if (!ticket()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          @let t = ticket()!;
          @if (isChat()) {
            <p class="nx-muted chat-head">Chat with {{ t.who }} · started {{ when(t.created_at) }} · <span [class]="'nx-pill ' + tone(t.status)">{{ label(t.status) }}</span></p>
          } @else {
          <section class="nx-card head">
            <span [class]="'nx-pill ' + tone(t.status)">{{ label(t.status) }}</span>
            <h2>{{ t.subject }}</h2>
            <p class="nx-muted meta">From {{ t.who }} · {{ categoryLabel(t.category) }} · {{ when(t.created_at) }}</p>
            @if (t.description) { <p class="desc">{{ t.description }}</p> }
          </section>
          }

          <ol class="thread" aria-label="Conversation">
            @for (e of shown(); track e.id) {
              @if (e.kind === 'comment') {
                <li class="msg" [class.mine]="e.author_type === 'admin'" [class.note]="e.internal">
                  <span class="who">{{ e.author_type === 'admin' ? (e.internal ? 'Staff note' : 'You (admin)') : t.who }} · {{ when(e.at) }}</span>
                  <p>{{ e.body }}</p>
                </li>
              } @else if (e.kind === 'status') {
                <li class="sys">Status changed to {{ label($any(e.to_value)) }} · {{ when(e.at) }}</li>
              }
            }
          </ol>

          <form class="nx-card reply" (submit)="$event.preventDefault(); act(null)">
            <label for="a-reply" class="nx-muted">Reply to {{ t.who }}</label>
            <textarea id="a-reply" rows="4" maxlength="5000" [value]="reply()" (input)="reply.set($any($event.target).value)"></textarea>
            <button class="nx-btn" type="submit" [disabled]="busy() || !reply().trim()">{{ busy() ? 'Sending…' : 'Send reply' }}</button>
            @if (isChat()) {
              @if (t.status !== 'closed') {
                <button class="nx-btn outline sm" type="button" (click)="act('closed')" [disabled]="busy()">{{ reply().trim() ? 'Send & close chat' : 'Close chat' }}</button>
              }
            } @else {
            <div class="nx-grid-2">
              @if (t.status === 'resolved' || t.status === 'closed') {
                <button class="nx-btn outline sm" type="button" (click)="act('open')" [disabled]="busy()">Reopen</button>
              } @else {
                <button class="nx-btn outline sm" type="button" (click)="act('resolved')" [disabled]="busy()">{{ reply().trim() ? 'Reply & resolve' : 'Mark resolved' }}</button>
              }
              @if (t.status !== 'closed') {
                <button class="nx-btn outline sm" type="button" (click)="act('closed')" [disabled]="busy()">{{ reply().trim() ? 'Reply & close' : 'Close' }}</button>
              }
            </div>
            }
          </form>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .chat-head { font-size: 12.5px; margin: 0; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .head { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
    .head h2 { font-family: var(--nx-font-display); font-size: 18px; margin: 4px 0 0; }
    .meta { font-size: 12.5px; margin: 0; }
    .desc { margin: 6px 0 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; }
    .thread { list-style: none; margin: 14px 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .msg { background: var(--nx-surface); border-radius: 14px; padding: 10px 12px; max-width: 88%; box-shadow: var(--nx-shadow-card); }
    .msg.mine { align-self: flex-end; background: var(--nx-primary-soft); }
    .msg.note { border: 1px dashed var(--nx-line); }
    .msg p { margin: 4px 0 0; font-size: 14px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
    .who { font-size: 11.5px; color: var(--nx-muted); }
    .sys { text-align: center; font-size: 12px; color: var(--nx-muted); }
    .reply { display: flex; flex-direction: column; gap: 8px; }
    .reply label { font-size: 13px; }
    textarea { width: 100%; font: 400 15px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 12px 14px; outline: none; resize: vertical; }
    textarea:focus { border-color: var(--nx-primary); }
    textarea::placeholder { color: var(--nx-muted); }
  `,
})
export class AdminTicketPage implements OnInit, OnDestroy {
  readonly id = input.required<string>();
  private readonly api = inject(DataGateway);
  private readonly store = inject(DataStore);
  private readonly toast = inject(ToastService);

  readonly ticket = signal<AdminTicket | null>(null);
  readonly events = signal<AdminTicketEvent[]>([]);
  readonly shown = computed(() => this.events().filter((e) => e.kind === 'comment' || e.kind === 'status'));
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly reply = signal('');
  readonly isChat = computed(() => this.ticket()?.subject === CHAT_SUBJECT);
  private timer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    void this.load();
    void this.markRead();
    // New messages from the user appear while the page is open.
    this.timer = setInterval(() => {
      if (document.hidden || this.busy()) return;
      void this.load(true).then(() => this.markRead());
    }, 5000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** The notifications that point here have been seen. */
  private async markRead(): Promise<void> {
    await this.store.notifications.load().catch(() => undefined);
    const link = `/admin/support/${this.id()}`;
    const now = new Date().toISOString();
    for (const n of this.store.notifications.items()) {
      if (n.link === link && !n.read_at) await this.store.notifications.patch(n.id, { read_at: now }).catch(() => undefined);
    }
  }

  async load(quiet = false): Promise<void> {
    if (!quiet) this.error.set(null);
    try {
      const r = await this.api.invoke<{ ticket: AdminTicket; events: AdminTicketEvent[] }>('user-admin', { action: 'get_ticket', ticket_id: this.id() });
      this.ticket.set(r.ticket);
      if (r.events.length !== this.events().length) this.events.set(r.events);
    } catch (e) {
      if (!quiet) this.error.set(e instanceof Error && e.message ? e.message : 'Could not load this request.');
    }
  }

  /** Sends the reply (if any) and/or moves the request to `status`. */
  async act(status: TicketStatus | null): Promise<void> {
    const body = this.reply().trim();
    if (!body && !status) return;
    this.busy.set(true);
    try {
      const r = await this.api.invoke<{ ticket: AdminTicket; events: AdminTicketEvent[] }>('user-admin', {
        action: 'reply_ticket',
        ticket_id: this.id(),
        body,
        ...(status ? { status } : {}),
      });
      this.ticket.set(r.ticket);
      this.events.set(r.events);
      this.reply.set('');
      await this.toast.show(body ? 'Reply sent. The user has been notified.' : `Marked ${this.label(r.ticket.status).toLowerCase()}.`, 'success');
      // Handled: clear this request's notifications from the bell.
      if (status === 'resolved' || status === 'closed') {
        const link = `/admin/support/${this.id()}`;
        for (const n of this.store.notifications.items()) if (n.link === link) await this.store.notifications.remove(n.id).catch(() => undefined);
      }
    } catch (e) {
      await this.toast.error(e, 'Could not send. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }

  label(s: TicketStatus): string {
    return STATUS_LABELS[s] ?? s;
  }

  tone(s: TicketStatus): string {
    return s === 'waiting_user' ? 'warn' : s === 'resolved' || s === 'closed' ? 'ok' : 'info';
  }

  categoryLabel(c: string): string {
    return TICKET_CATEGORIES.find((x) => x.value === c)?.label ?? c;
  }

  when(iso: string): string {
    return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }
}
