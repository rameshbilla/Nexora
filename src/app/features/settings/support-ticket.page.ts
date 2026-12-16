import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { STATUS_LABELS, SupportService, SupportTicket, TICKET_CATEGORIES, TicketEvent, TicketStatus } from './support.service';

/** One support request and its conversation. Staff-only notes never reach the app. */
@Component({
  selector: 'nx-support-ticket',
  imports: [IonContent, BackHeaderComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="ticket() ? 'Request #' + ticket()!.number : 'Request'" fallback="/settings/support" />
      <main class="nx-page">
        @if (error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load()">Retry</button></nx-error-state>
        } @else if (!ticket()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          @let t = ticket()!;
          <section class="nx-card head">
            <span class="nx-pill" [class]="'nx-pill ' + tone(t.status)">{{ label(t.status) }}</span>
            <h2>{{ t.subject }}</h2>
            <p class="nx-muted meta">{{ categoryLabel(t.category) }} · opened {{ when(t.created_at) }}</p>
            @if (t.description) { <p class="desc">{{ t.description }}</p> }
            @if (t.resolution && (t.status === 'resolved' || t.status === 'closed')) {
              <div class="nx-banner ok"><span><b>Resolution</b><br />{{ t.resolution }}</span></div>
            }
          </section>

          <ol class="thread" aria-label="Conversation">
            @for (e of shown(); track e.id) {
              @if (e.kind === 'comment') {
                <li class="msg" [class.mine]="e.author_type === 'user'">
                  <span class="who">{{ e.author_type === 'user' ? 'You' : 'Nexora support' }} · {{ when(e.at) }}</span>
                  <p>{{ e.body }}</p>
                </li>
              } @else if (e.kind === 'status') {
                <li class="sys">Status changed to {{ label($any(e.to_value)) }} · {{ when(e.at) }}</li>
              }
            }
          </ol>

          @if (t.status !== 'closed') {
            <form class="nx-card reply" (submit)="$event.preventDefault(); send()">
              <label for="reply" class="nx-muted">Add a reply</label>
              <textarea id="reply" rows="3" maxlength="5000" [value]="reply()" (input)="reply.set($any($event.target).value)"></textarea>
              <button class="nx-btn" type="submit" [disabled]="busy() || !reply().trim()">{{ busy() ? 'Sending…' : 'Send' }}</button>
            </form>
          } @else {
            <p class="nx-muted closed">This request is closed. Start a new one if you still need help.</p>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
    .head h2 { font-family: var(--nx-font-display); font-size: 18px; margin: 4px 0 0; }
    .meta { font-size: 12.5px; margin: 0; }
    .desc { margin: 6px 0 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; }
    .thread { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .msg { background: var(--nx-surface); border-radius: 14px; padding: 10px 12px; max-width: 88%; box-shadow: var(--nx-shadow-card); }
    .msg.mine { align-self: flex-end; background: var(--nx-primary-soft); }
    .msg p { margin: 4px 0 0; font-size: 14px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
    .who { font-size: 11.5px; color: var(--nx-muted); }
    .sys { text-align: center; font-size: 12px; color: var(--nx-muted); }
    .reply { display: flex; flex-direction: column; gap: 8px; }
    .reply label { font-size: 13px; }
    textarea { width: 100%; font: 400 15px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 12px 14px; outline: none; resize: vertical; }
    textarea:focus { border-color: var(--nx-primary); }
    textarea::placeholder { color: var(--nx-muted); }
    .closed { text-align: center; font-size: 13px; }
  `,
})
export class SupportTicketPage implements OnInit {
  readonly id = input.required<string>();
  private readonly svc = inject(SupportService);
  private readonly toast = inject(ToastService);

  readonly ticket = signal<SupportTicket | null>(null);
  readonly events = signal<TicketEvent[]>([]);
  readonly shown = computed(() => this.events().filter((e) => e.kind === 'comment' || e.kind === 'status'));
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly reply = signal('');

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      const { ticket, events } = await this.svc.ticket(this.id());
      if (!ticket) {
        this.error.set('This request was not found.');
        return;
      }
      this.ticket.set(ticket);
      this.events.set(events);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load this request.');
    }
  }

  async send(): Promise<void> {
    const body = this.reply().trim();
    if (!body) return;
    this.busy.set(true);
    try {
      const ev = await this.svc.comment(this.id(), body);
      this.events.update((list) => [...list, ev]);
      this.reply.set('');
    } catch (e) {
      await this.toast.error(e, 'Could not send your reply. Please try again.');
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
