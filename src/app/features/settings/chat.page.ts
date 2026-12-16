import { AfterViewChecked, ChangeDetectionStrategy, Component, ElementRef, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { IonContent, IonFooter, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CHAT_SUBJECT, SupportService, SupportTicket, TicketEvent } from './support.service';

/** How often new messages are fetched while the chat is open. */
const POLL_MS = 5000;

/**
 * Chat with admin: one running conversation per user (a support ticket with the subject
 * CHAT_SUBJECT). The super admin answers from User management → Support; replies also arrive in
 * the notification bell. When the admin closes the chat, the next message starts a new one.
 */
@Component({
  selector: 'nx-chat',
  imports: [IonContent, IonFooter, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content #content>
      <nx-back-header title="Chat with admin" fallback="/tabs/profile" />
      <main class="chat" aria-live="polite">
        @if (loading()) {
          <p class="nx-muted center">Loading…</p>
        } @else if (!messages().length) {
          <div class="intro">
            <span class="ic" aria-hidden="true"><ion-icon name="chatbubbles-outline"></ion-icon></span>
            <h2>Message the admin</h2>
            <p class="nx-muted">Ask a question, report a problem or suggest a feature. You'll get a notification when the admin replies.</p>
          </div>
        }
        @for (m of messages(); track m.id) {
          @if (m.kind === 'comment') {
            <div class="bubble" [class.mine]="m.author_type === 'user'">
              <p>{{ m.body }}</p>
              <span class="at">{{ m.author_type === 'user' ? '' : 'Admin · ' }}{{ when(m.at) }}</span>
            </div>
          } @else if (m.kind === 'status' && m.to_value === 'closed') {
            <p class="sys">The admin closed this chat. Send a message to start a new one.</p>
          }
        }
      </main>
    </ion-content>
    <ion-footer class="ion-no-border">
      <form class="send" (submit)="$event.preventDefault(); send()">
        <textarea rows="1" maxlength="5000" placeholder="Type a message" [value]="draft()" (input)="draft.set($any($event.target).value)" aria-label="Message"></textarea>
        <button type="submit" [disabled]="busy() || !draft().trim()" aria-label="Send"><ion-icon name="send"></ion-icon></button>
      </form>
    </ion-footer>
  `,
  styles: `
    .chat { padding: 8px 16px 24px; display: flex; flex-direction: column; gap: 10px; }
    .center { text-align: center; }
    .intro { text-align: center; padding: 32px 12px; display: flex; flex-direction: column; align-items: center; gap: 8px; }
    .intro .ic { width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; font-size: 30px; background: var(--nx-primary-soft); color: var(--nx-primary); }
    .intro h2 { font: 700 18px var(--nx-font-display); margin: 4px 0 0; }
    .intro p { margin: 0; font-size: 13.5px; }
    .bubble { max-width: 82%; align-self: flex-start; background: var(--nx-surface); box-shadow: var(--nx-shadow-card); border-radius: 18px; border-top-left-radius: 6px; padding: 10px 14px; }
    .bubble.mine { align-self: flex-end; background: var(--nx-primary); color: var(--nx-primary-contrast); border-radius: 18px; border-bottom-right-radius: 6px; }
    .bubble p { margin: 0; font-size: 14.5px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
    .at { display: block; margin-top: 4px; font-size: 11px; opacity: 0.7; text-align: right; }
    .sys { text-align: center; font-size: 12.5px; color: var(--nx-muted); margin: 6px 0; }
    ion-footer { background: var(--nx-bg); }
    .send { display: flex; gap: 10px; align-items: flex-end; padding: 8px 16px calc(10px + env(safe-area-inset-bottom, 0px)); }
    .send textarea { flex: 1; min-width: 0; resize: none; max-height: 120px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 22px; padding: 11px 16px; font: 400 14.5px var(--nx-font-body); outline: none; field-sizing: content; }
    .send textarea:focus { border-color: var(--nx-primary); }
    .send button { width: 46px; height: 46px; border-radius: 50%; border: 0; background: var(--nx-primary); color: #fff; font-size: 20px; display: grid; place-items: center; cursor: pointer; flex: none; }
    .send button:disabled { opacity: 0.5; }
  `,
})
export class ChatPage implements OnInit, OnDestroy, AfterViewChecked {
  private readonly svc = inject(SupportService);
  private readonly store = inject(DataStore);
  private readonly toast = inject(ToastService);
  private readonly content = viewChild('content', { read: ElementRef<HTMLIonContentElement> });

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly draft = signal('');
  readonly messages = signal<TicketEvent[]>([]);
  /** The open chat, or null until the first message is sent. */
  private ticket: SupportTicket | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private shownCount = 0;

  async ngOnInit(): Promise<void> {
    await this.refresh();
    this.loading.set(false);
    this.timer = setInterval(() => void this.refresh(), POLL_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  ngAfterViewChecked(): void {
    const n = this.messages().length;
    if (n !== this.shownCount) {
      this.shownCount = n;
      void this.content()?.nativeElement.scrollToBottom(200);
    }
  }

  /** Finds the open chat and loads its messages; marks the admin's replies as read. */
  private async refresh(): Promise<void> {
    if (document.hidden) return;
    try {
      if (!this.ticket) {
        const all = await this.svc.tickets(true);
        this.ticket = all.find((t) => t.subject === CHAT_SUBJECT && t.status !== 'closed') ?? null;
      }
      if (!this.ticket) return;
      const { ticket, events } = await this.svc.ticket(this.ticket.id);
      this.ticket = ticket;
      const shown = events.filter((e) => e.kind === 'comment' || (e.kind === 'status' && e.to_value === 'closed'));
      if (shown.length !== this.messages().length) this.messages.set(shown);
      // Closed by the admin: the next message starts a new chat.
      if (ticket?.status === 'closed') this.ticket = null;
      await this.markRead();
    } catch {
      /* offline: try again on the next tick */
    }
  }

  private async markRead(): Promise<void> {
    const now = new Date().toISOString();
    for (const n of this.store.notifications.items()) {
      if (n.link === '/chat' && !n.read_at) await this.store.notifications.patch(n.id, { read_at: now }).catch(() => undefined);
    }
  }

  async send(): Promise<void> {
    const body = this.draft().trim();
    if (!body || this.busy()) return;
    this.busy.set(true);
    try {
      this.ticket ??= await this.svc.create({ subject: CHAT_SUBJECT, description: '', category: 'other' });
      const ev = await this.svc.comment(this.ticket.id, body);
      this.messages.update((list) => [...list.filter((m) => m.kind === 'comment'), ev]);
      this.draft.set('');
    } catch (e) {
      await this.toast.error(e, 'Could not send your message. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }

  when(iso: string): string {
    return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }
}
