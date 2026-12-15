import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { fmt } from '../core/format';
import { DirectoryEntry, Ticket, TicketEvent } from '../core/models';
import { Session } from '../core/session';
import { errorText, Toasts } from '../core/ui';
import { PillComponent } from '../shared/pill';
import { TICKET_CATEGORIES } from './support.page';

interface TicketView {
  ticket: Ticket;
  events: TicketEvent[];
  support_access: { granted_at: string; expires_at: string } | null;
  account_status: { status: string } | null;
}

@Component({
  selector: 'ax-ticket',
  imports: [FormsModule, RouterLink, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <p><a routerLink="/support">← Support</a></p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      @if (v(); as v) {
        <div class="page-head">
          <div><h1>#{{ v.ticket.number }} {{ v.ticket.subject }}</h1>
            <p><ax-pill [value]="v.ticket.status" /> <ax-pill [value]="v.ticket.priority" /> · {{ label(v.ticket.category) }} · opened {{ time(v.ticket.created_at) }} via {{ v.ticket.source }}</p></div>
        </div>
        <div class="layout">
          <div>
            <section class="card">
              <h2>Request</h2>
              <p class="pre">{{ v.ticket.description || '(no description)' }}</p>
            </section>
            <section class="card">
              <h2>History</h2>
              <ol class="timeline">
                @for (e of v.events; track e.id) {
                  <li [class.internal]="e.internal">
                    <span class="meta">{{ time(e.at) }} · {{ who(e) }}{{ e.internal ? ' · internal note' : '' }}</span>
                    @switch (e.kind) {
                      @case ('comment') { <p class="pre">{{ e.body }}</p> }
                      @case ('created') { <p>Ticket opened.</p> }
                      @case ('assignment') { <p>Assigned to {{ adminName(e.to_value) }}.</p> }
                      @default { <p>{{ label(e.kind) }}: {{ label(e.from_value) }} → <b>{{ label(e.to_value) }}</b></p> }
                    }
                  </li>
                }
              </ol>
              @if (session.can('support.manage') && v.ticket.status !== 'closed') {
                <form (ngSubmit)="comment()">
                  <label class="field"><span>Add a comment</span><textarea name="c" rows="3" maxlength="5000" [(ngModel)]="note"></textarea></label>
                  <div class="toolbar">
                    <label class="check"><input type="checkbox" name="int" [(ngModel)]="internal" /> Internal note (not visible to the user)</label>
                    <span style="flex:1"></span>
                    <button class="btn" type="submit" [disabled]="!note.trim()">{{ internal ? 'Add internal note' : 'Reply to user' }}</button>
                  </div>
                </form>
              }
            </section>
          </div>

          <aside>
            <section class="card">
              <h2>User</h2>
              @if (v.ticket.user; as u) {
                <dl class="kv"><dt>Name</dt><dd>{{ u.full_name || '—' }}</dd><dt>Contact</dt><dd>{{ u.email || (u.phone ? '+' + u.phone : '—') }}</dd>
                  <dt>Account</dt><dd><ax-pill [value]="v.account_status?.status ?? 'active'" /></dd>
                  <dt>Support access</dt><dd>{{ v.support_access ? 'Granted until ' + time(v.support_access.expires_at) : 'Not granted' }}</dd></dl>
                @if (session.can('users.view') && v.ticket.user_id) { <p><a [routerLink]="['/users', v.ticket.user_id]">Open profile</a></p> }
              } @else { <p>{{ v.ticket.contact_email || 'No contact' }}</p> }
            </section>
            @if (session.can('support.manage')) {
              <section class="card">
                <h2>Manage</h2>
                <label class="field"><span>Status</span><select [(ngModel)]="edit.status"><option value="open">New</option><option value="in_progress">In progress</option><option value="waiting_user">Waiting for user</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label>
                <label class="field"><span>Priority</span><select [(ngModel)]="edit.priority"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
                <label class="field"><span>Category</span><select [(ngModel)]="edit.category">@for (c of cats; track c) { <option [value]="c">{{ label(c) }}</option> }</select></label>
                <label class="field"><span>Assigned to</span><select [(ngModel)]="edit.assigned_to"><option [ngValue]="null">Unassigned</option>@for (a of staff(); track a.id) { <option [ngValue]="a.id">{{ a.full_name || a.email }}</option> }</select></label>
                <label class="field"><span>Resolution</span><textarea rows="3" maxlength="2000" [(ngModel)]="edit.resolution" placeholder="Required to resolve or close"></textarea></label>
                <button type="button" class="btn" (click)="save()">Save changes</button>
              </section>
            }
          </aside>
        </div>
      }
    </div>
  `,
  styles: `
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
    @media (max-width: 960px) { .layout { grid-template-columns: 1fr; } }
    aside .card + .card { margin-top: 16px; }
    .pre { white-space: pre-wrap; margin: 0; }
    .timeline { list-style: none; padding: 0; margin: 0 0 16px; }
    .timeline li { padding: 10px 12px; border-left: 2px solid var(--nx-line); margin-left: 4px; }
    .timeline li.internal { background: var(--nx-warning-soft); border-left-color: var(--nx-warning); border-radius: 0 8px 8px 0; }
    .timeline p { margin: 2px 0 0; }
    .meta { font-size: 12px; color: var(--nx-muted); }
  `,
})
export class TicketPage implements OnInit {
  readonly id = input.required<string>();
  protected readonly session = inject(Session);
  private readonly toasts = inject(Toasts);
  protected readonly cats = TICKET_CATEGORIES;
  protected readonly v = signal<TicketView | null>(null);
  protected readonly directory = signal<DirectoryEntry[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly staff = computed(() => this.directory().filter((a) => a.status === 'active' && a.can_support));
  protected edit = { status: '', priority: '', category: '', assigned_to: null as string | null, resolution: '' };
  protected note = '';
  protected internal = false;
  protected readonly label = fmt.label;
  protected readonly time = fmt.time;

  ngOnInit(): void {
    void this.load();
    void this.session.call<DirectoryEntry[]>('admins.directory').then((d) => this.directory.set(d), () => undefined);
  }

  protected who(e: TicketEvent): string {
    return e.author_type === 'user' ? 'User' : e.author_type === 'system' ? 'System' : this.adminName(e.author_admin_id);
  }

  protected adminName(id: string | null): string {
    if (!id) return 'nobody';
    const a = this.directory().find((x) => x.id === id);
    return a ? a.full_name || a.email : 'Staff';
  }

  private async load(): Promise<void> {
    try {
      const v = await this.session.call<TicketView>('support.get', { id: this.id() });
      this.v.set(v);
      const t = v.ticket;
      this.edit = { status: t.status, priority: t.priority, category: t.category, assigned_to: t.assigned_to, resolution: t.resolution ?? '' };
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  protected async save(): Promise<void> {
    try {
      await this.session.call('support.update', { id: this.id(), ...this.edit, resolution: this.edit.resolution.trim() });
      this.toasts.show('Ticket updated.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async comment(): Promise<void> {
    try {
      await this.session.call('support.comment', { id: this.id(), body: this.note.trim(), internal: this.internal });
      this.note = '';
      this.internal = false;
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }
}
