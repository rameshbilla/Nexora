import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ago, fmt } from '../core/format';
import { Paged, Ticket } from '../core/models';
import { Session } from '../core/session';
import { Dialogs, errorText, Toasts } from '../core/ui';
import { PillComponent } from '../shared/pill';

export const TICKET_CATEGORIES = ['account', 'login', 'sync', 'notifications', 'feature', 'bug', 'data_privacy', 'billing', 'other'];
const PAGE = 25;

@Component({
  selector: 'ax-support',
  imports: [FormsModule, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div><h1>Support</h1><p>Tickets from the app and from email. Staff never see a user's financial records here.</p></div>
        @if (session.can('support.manage')) { <button type="button" class="btn" (click)="creating.set(!creating())">{{ creating() ? 'Close' : 'New ticket' }}</button> }
      </div>

      @if (creating()) {
        <form class="card" (ngSubmit)="create()">
          <h2>New ticket</h2>
          <div class="grid two">
            <label class="field"><span>User id (optional)</span><input name="uid" [(ngModel)]="draft.user_id" placeholder="From the user's profile" /></label>
            <label class="field"><span>Contact email (if no user id)</span><input name="em" type="email" [(ngModel)]="draft.contact_email" /></label>
          </div>
          <label class="field"><span>Subject</span><input name="subj" required minlength="3" maxlength="140" [(ngModel)]="draft.subject" /></label>
          <label class="field"><span>Description</span><textarea name="desc" rows="3" maxlength="5000" [(ngModel)]="draft.description"></textarea></label>
          <div class="toolbar">
            <select name="cat" aria-label="Category" [(ngModel)]="draft.category">@for (c of cats; track c) { <option [value]="c">{{ label(c) }}</option> }</select>
            <select name="pri" aria-label="Priority" [(ngModel)]="draft.priority"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select>
            <select name="src" aria-label="Source" [(ngModel)]="draft.source"><option value="admin">Phone / in person</option><option value="email">Email</option></select>
            <button class="btn" type="submit" [disabled]="draft.subject.trim().length < 3">Create ticket</button>
          </div>
        </form>
      }

      <form class="toolbar" (ngSubmit)="search()" role="search">
        <input type="search" name="q" placeholder="Ticket number or subject" aria-label="Search tickets" [(ngModel)]="f.q" />
        <select name="status" aria-label="Status" [(ngModel)]="f.status" (change)="search()">
          <option value="active">Open (all)</option><option value="">Any status</option><option value="open">New</option><option value="in_progress">In progress</option><option value="waiting_user">Waiting for user</option><option value="resolved">Resolved</option><option value="closed">Closed</option>
        </select>
        <select name="priority" aria-label="Priority" [(ngModel)]="f.priority" (change)="search()"><option value="">Any priority</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select>
        <select name="category" aria-label="Category" [(ngModel)]="f.category" (change)="search()"><option value="">Any category</option>@for (c of cats; track c) { <option [value]="c">{{ label(c) }}</option> }</select>
        <select name="assigned" aria-label="Assignee" [(ngModel)]="f.assigned" (change)="search()"><option value="">Anyone</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option></select>
        <button class="btn ghost" type="submit">Search</button>
      </form>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }

      <div class="table-wrap"><table class="data">
        <thead><tr><th>Ticket</th><th>User</th><th>Category</th><th>Priority</th><th>Status</th><th>Updated</th></tr></thead>
        <tbody>
          @for (t of page()?.rows ?? []; track t.id) {
            <tr class="click" tabindex="0" (click)="open(t)" (keydown.enter)="open(t)">
              <td><b>#{{ t.number }}</b> {{ t.subject }}</td>
              <td>{{ t.user?.full_name || t.user?.email || t.contact_email || '—' }}</td>
              <td>{{ label(t.category) }}</td>
              <td><ax-pill [value]="t.priority" /></td>
              <td><ax-pill [value]="t.status" /></td>
              <td>{{ ago(t.updated_at) }}</td>
            </tr>
          } @empty { <tr><td colspan="6" class="empty">No tickets match.</td></tr> }
        </tbody>
      </table></div>
      @if (page(); as p) {
        <div class="pager"><span>{{ n(p.total) }} tickets</span>
          <span><button type="button" class="btn ghost sm" [disabled]="offset() === 0" (click)="go(-1)">Previous</button>
          <button type="button" class="btn ghost sm" [disabled]="offset() + PAGE >= p.total" (click)="go(1)">Next</button></span></div>
      }
    </div>
  `,
})
export class SupportPage implements OnInit {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  protected readonly dialogs = inject(Dialogs);
  protected readonly PAGE = PAGE;
  protected readonly cats = TICKET_CATEGORIES;
  protected f = { q: '', status: 'active', priority: '', category: '', assigned: '' };
  protected draft = { user_id: '', contact_email: '', subject: '', description: '', category: 'other', priority: 'normal', source: 'admin' };
  protected readonly creating = signal(false);
  protected readonly page = signal<Paged<Ticket> | null>(null);
  protected readonly offset = signal(0);
  protected readonly error = signal<string | null>(null);
  protected readonly label = fmt.label;
  protected readonly n = fmt.num;
  protected readonly ago = ago;

  ngOnInit(): void {
    void this.load();
  }

  protected search(): void {
    this.offset.set(0);
    void this.load();
  }

  protected go(dir: number): void {
    this.offset.update((o) => Math.max(0, o + dir * PAGE));
    void this.load();
  }

  protected open(t: Ticket): void {
    void this.router.navigate(['/support', t.id]);
  }

  protected async create(): Promise<void> {
    try {
      const t = await this.session.call<Ticket>('support.create', {
        ...this.draft,
        user_id: this.draft.user_id.trim() || null,
        contact_email: this.draft.contact_email.trim() || null,
      });
      this.toasts.show(`Ticket #${t.number} created.`);
      this.creating.set(false);
      this.draft = { user_id: '', contact_email: '', subject: '', description: '', category: 'other', priority: 'normal', source: 'admin' };
      this.open(t);
    } catch (e) {
      this.toasts.error(e);
    }
  }

  private async load(): Promise<void> {
    try {
      this.page.set(await this.session.call<Paged<Ticket>>('support.list', { ...this.f, q: this.f.q.trim() || undefined, limit: PAGE, offset: this.offset() }));
      this.error.set(null);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
