import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { diffKeys, fmt } from '../core/format';
import { AuditRow, DirectoryEntry, Paged } from '../core/models';
import { Session } from '../core/session';
import { errorText, Toasts } from '../core/ui';

const PAGE = 50;

/** Read-only view of the append-only, hash-chained admin audit log. */
@Component({
  selector: 'ax-audit',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div><h1>Audit log</h1><p>Every sensitive admin action. Records cannot be edited or deleted, and each one is chained to the one before it.</p></div>
        <button type="button" class="btn ghost" (click)="verify()" [disabled]="verifying()">{{ verifying() ? 'Verifying…' : 'Verify integrity' }}</button>
      </div>
      @if (check(); as c) {
        <p class="notice" [class.danger]="!c.ok" role="status">{{ c.ok ? 'Integrity verified: ' + n(c.checked) + ' records, chain unbroken.' : 'Chain broken at record #' + c.first_bad_seq + '. Investigate immediately.' }}</p>
      }
      <form class="toolbar" (ngSubmit)="search()">
        <select name="admin" aria-label="Administrator" [(ngModel)]="f.admin_id"><option value="">Any administrator</option>@for (a of admins(); track a.id) { <option [value]="a.id">{{ a.full_name || a.email }}</option> }</select>
        <select name="action" aria-label="Action" [(ngModel)]="f.action">
          <option value="">Any action</option><option value="auth.">Sign-in & sign-out</option><option value="user.">User changes</option><option value="admin.">Admin & role changes</option>
          <option value="feature.">Feature changes</option><option value="notification.">Notifications</option><option value="config.">Configuration</option>
          <option value="category.">Categories</option><option value="content.">Content</option><option value="support.">Support</option><option value="user.deletion">Account deletion</option>
        </select>
        <input name="eid" placeholder="Record id" aria-label="Affected record id" [(ngModel)]="f.entity_id" />
        <label class="check">From <input type="date" name="from" [(ngModel)]="f.from" /></label>
        <label class="check">To <input type="date" name="to" [(ngModel)]="f.to" /></label>
        <button class="btn" type="submit">Filter</button>
      </form>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      <div class="table-wrap"><table class="data">
        <thead><tr><th>#</th><th>When</th><th>Administrator</th><th>Action</th><th>Record</th><th>Changes</th><th>From</th></tr></thead>
        <tbody>@for (r of page()?.rows ?? []; track r.id) {
          <tr class="click" (click)="open.set(open() === r.id ? null : r.id)">
            <td class="mono">{{ r.seq }}</td><td>{{ time(r.at) }}</td>
            <td>{{ r.admin_email || 'System' }}<span class="cell-sub">{{ label(r.admin_role) }}</span></td>
            <td class="mono">{{ r.action }}</td>
            <td>{{ r.entity_type || '—' }}<span class="cell-sub mono">{{ r.entity_id }}</span></td>
            <td class="small">{{ changes(r) }}</td>
            <td class="mono small">{{ r.ip || '—' }}</td>
          </tr>
          @if (open() === r.id) {
            <tr><td colspan="7">
              <div class="detail">
                @if (r.before) { <div><b>Before</b><pre>{{ json(r.before) }}</pre></div> }
                @if (r.after) { <div><b>After</b><pre>{{ json(r.after) }}</pre></div> }
                @if (hasMeta(r)) { <div><b>Details</b><pre>{{ json(r.metadata) }}</pre></div> }
                <div class="small muted">Device: {{ r.user_agent || '—' }}<br />Hash: <span class="mono">{{ r.hash }}</span></div>
              </div>
            </td></tr>
          }
        } @empty { <tr><td colspan="7" class="empty">No records match.</td></tr> }</tbody>
      </table></div>
      @if (page(); as p) {
        <div class="pager"><span>{{ n(p.total) }} records</span>
          <span><button type="button" class="btn ghost sm" [disabled]="offset() === 0" (click)="go(-1)">Newer</button>
          <button type="button" class="btn ghost sm" [disabled]="offset() + PAGE >= p.total" (click)="go(1)">Older</button></span></div>
      }
    </div>
  `,
  styles: `
    .detail { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
    pre { background: var(--nx-surface-2); padding: 8px; border-radius: 8px; overflow: auto; max-height: 240px; font-size: 12px; margin: 4px 0 0; }
  `,
})
export class AuditPage implements OnInit {
  private readonly session = inject(Session);
  private readonly toasts = inject(Toasts);
  protected readonly PAGE = PAGE;
  protected f = { admin_id: '', action: '', entity_id: '', from: '', to: '' };
  protected readonly page = signal<Paged<AuditRow> | null>(null);
  protected readonly admins = signal<DirectoryEntry[]>([]);
  protected readonly offset = signal(0);
  protected readonly open = signal<number | null>(null);
  protected readonly check = signal<{ ok: boolean; checked: number; first_bad_seq: number | null } | null>(null);
  protected readonly verifying = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly time = fmt.time;
  protected readonly n = fmt.num;
  protected readonly label = fmt.label;

  ngOnInit(): void {
    void this.load();
    void this.session.call<DirectoryEntry[]>('admins.directory').then((a) => this.admins.set(a), () => undefined);
  }

  protected changes(r: AuditRow): string {
    const keys = diffKeys(r.before, r.after);
    if (keys.length) return keys.slice(0, 4).join(', ') + (keys.length > 4 ? ` +${keys.length - 4}` : '');
    return '';
  }

  protected hasMeta(r: AuditRow): boolean {
    return Object.keys(r.metadata ?? {}).length > 0;
  }

  protected json(v: unknown): string {
    return JSON.stringify(v, null, 2);
  }

  protected search(): void {
    this.offset.set(0);
    void this.load();
  }

  protected go(dir: number): void {
    this.offset.update((o) => Math.max(0, o + dir * PAGE));
    void this.load();
  }

  protected async verify(): Promise<void> {
    this.verifying.set(true);
    try {
      this.check.set(await this.session.call('audit.verify'));
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    } finally {
      this.verifying.set(false);
    }
  }

  private async load(): Promise<void> {
    const clean = Object.fromEntries(Object.entries(this.f).filter(([, v]) => v.trim()));
    try {
      this.page.set(await this.session.call<Paged<AuditRow>>('audit.search', { ...clean, limit: PAGE, offset: this.offset() }));
      this.error.set(null);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
