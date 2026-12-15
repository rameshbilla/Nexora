import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { fmt } from '../core/format';
import { DeletionRequest } from '../core/models';
import { Session } from '../core/session';
import { Dialogs, errorText, Toasts } from '../core/ui';
import { PillComponent } from '../shared/pill';

/**
 * Account deletion workflow: pending → approved → completed (or rejected / cancelled). Carrying
 * out a request runs the same permanent deletion as the user's own in-app deletion, after typing
 * the account's email, mobile or id. A pseudonymous record of the request is kept for two years.
 */
@Component({
  selector: 'ax-deletions',
  imports: [FormsModule, RouterLink, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div><h1>Account deletion requests</h1><p>Review, approve and carry out deletions. Users can also delete their account themselves in the app.</p></div>
        <select aria-label="Status" [(ngModel)]="status" (change)="load()">
          <option value="">All</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="completed">Completed</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option>
        </select>
      </div>
      <p class="notice">Retention: deletion removes the account, every record and every stored file. A pseudonymous record (hashed id, consents, dates) is kept for legal purposes.</p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Account</th><th>Status</th><th>Requested</th><th>Reason</th><th>Decision</th><th></th></tr></thead>
        <tbody>
          @for (r of rows(); track r.id) {
            <tr>
              <td>@if (r.user_id) { <a [routerLink]="['/users', r.user_id]">{{ r.user?.full_name || r.user?.email || r.contact_masked }}</a> } @else { <span class="muted">{{ r.contact_masked || 'Deleted account' }}</span> }<span class="cell-sub">via {{ r.source }}</span></td>
              <td><ax-pill [value]="r.status" /></td>
              <td>{{ date(r.requested_at) }}</td>
              <td class="small">{{ r.reason || '—' }}</td>
              <td class="small">{{ r.decided_at ? date(r.decided_at) : '' }} {{ r.decision_note }}{{ r.completed_at ? ' · deleted ' + date(r.completed_at) : '' }}</td>
              <td class="acts">
                @if (session.can('users.delete')) {
                  @if (r.status === 'pending') {
                    <button type="button" class="btn sm" (click)="decide(r, 'approve')">Approve</button>
                    <button type="button" class="btn ghost sm" (click)="decide(r, 'reject')">Reject</button>
                  }
                  @if (r.status === 'approved') {
                    <button type="button" class="btn danger sm" (click)="execute(r)">Delete account</button>
                    <button type="button" class="link" (click)="decide(r, 'cancel')">Cancel</button>
                  }
                }
              </td>
            </tr>
          } @empty { <tr><td colspan="6" class="empty">No requests.</td></tr> }
        </tbody>
      </table></div>
    </div>
  `,
  styles: `.acts { white-space: nowrap; display: flex; gap: 6px; align-items: center; }`,
})
export class DeletionsPage implements OnInit {
  protected readonly session = inject(Session);
  private readonly dialogs = inject(Dialogs);
  private readonly toasts = inject(Toasts);
  protected status = 'pending';
  protected readonly rows = signal<DeletionRequest[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly date = fmt.date;

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    try {
      this.rows.set(await this.session.call<DeletionRequest[]>('deletion.list', { status: this.status }));
      this.error.set(null);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  protected async decide(r: DeletionRequest, decision: 'approve' | 'reject' | 'cancel'): Promise<void> {
    const note = await this.dialogs.open({
      title: { approve: 'Approve this deletion request?', reject: 'Reject this request?', cancel: 'Cancel this request?' }[decision],
      message: decision === 'approve' ? 'Approving does not delete anything yet. Confirm the identity check first.' : 'The account stays as it is.',
      confirmLabel: { approve: 'Approve', reject: 'Reject', cancel: 'Cancel request' }[decision],
      input: { label: decision === 'approve' ? 'How was the request verified?' : 'Reason', required: decision !== 'cancel', multiline: true },
    });
    if (note === null) return;
    try {
      await this.session.call('deletion.decide', { id: r.id, decision, note });
      this.toasts.show('Request updated.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async execute(r: DeletionRequest): Promise<void> {
    const confirm = await this.dialogs.open({
      title: 'Permanently delete this account?',
      message: 'This removes the account, every record and all stored files, and revokes mailbox access. It cannot be undone.',
      confirmLabel: 'Delete permanently',
      danger: true,
      input: { label: 'Type the account’s email, mobile number (digits) or user id', required: true },
    });
    if (confirm === null) return;
    try {
      await this.session.call('deletion.execute', { id: r.id, confirm });
      this.toasts.show('Account deleted.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }
}
