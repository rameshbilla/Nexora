import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { fmt } from '../core/format';
import { Audience, Broadcast, NotificationKind, Template } from '../core/models';
import { Session } from '../core/session';
import { Dialogs, errorText, Toasts } from '../core/ui';
import { PillComponent } from '../shared/pill';

const KINDS: { key: NotificationKind; label: string }[] = [
  { key: 'announcement', label: 'Global announcement' }, { key: 'app_update', label: 'App update' }, { key: 'maintenance', label: 'Maintenance' },
  { key: 'feature', label: 'Feature announcement' }, { key: 'targeted', label: 'Targeted message' },
];

/**
 * Compose → preview the exact audience size → confirm → send. The server refuses the send if the
 * audience changed since the preview. Blocked and deactivated accounts never receive messages.
 */
@Component({
  selector: 'ax-notifications',
  imports: [FormsModule, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Notifications</h1><p>Messages appear in the app's notification inbox, and as a push notification where push is set up.</p></div></div>
      <div class="tabs" role="tablist">
        @if (session.can('notifications.send')) { <button type="button" role="tab" [class.active]="tab() === 'compose'" (click)="tab.set('compose')">Compose</button> }
        <button type="button" role="tab" [class.active]="tab() === 'history'" (click)="tab.set('history')">History</button>
        <button type="button" role="tab" [class.active]="tab() === 'templates'" (click)="tab.set('templates')">Templates</button>
      </div>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }

      @if (tab() === 'compose') {
        <div class="grid two">
          <form class="card" (ngSubmit)="preview()">
            <h2>Message</h2>
            @if (templates().length) {
              <label class="field"><span>Start from a template</span>
                <select name="tpl" (change)="useTemplate($any($event.target).value)"><option value="">—</option>@for (t of templates(); track t.id) { <option [value]="t.id">{{ t.name }}</option> }</select></label>
            }
            <label class="field"><span>Type</span><select name="kind" [(ngModel)]="msg.kind" (ngModelChange)="reset()">@for (k of kinds; track k.key) { <option [value]="k.key">{{ k.label }}</option> }</select></label>
            <label class="field"><span>Title ({{ msg.title.length }}/120)</span><input name="title" maxlength="120" required [(ngModel)]="msg.title" (ngModelChange)="reset()" /></label>
            <label class="field"><span>Message ({{ msg.body.length }}/1000)</span><textarea name="body" rows="4" maxlength="1000" [(ngModel)]="msg.body" (ngModelChange)="reset()"></textarea></label>
            <label class="field"><span>Open in the app (optional)</span><input name="link" maxlength="200" placeholder="/money" [(ngModel)]="msg.link" (ngModelChange)="reset()" /></label>

            <h2 style="margin-top:8px">Audience</h2>
            <label class="field"><span>Send to</span>
              <select name="aud" [(ngModel)]="aud.type" (ngModelChange)="reset()">
                <option value="all">All active users</option><option value="plan">Users on a plan</option><option value="users">Selected users</option>
                <option value="inactive">Users inactive for N days</option><option value="active">Users active in the last N days</option>
                <option value="new">Users who joined in the last N days</option><option value="app_version_below">Users on an app version below…</option>
              </select></label>
            @switch (aud.type) {
              @case ('plan') { <div class="toolbar"><label class="check"><input type="checkbox" name="pf" [(ngModel)]="aud.free" (ngModelChange)="reset()" /> Free</label><label class="check"><input type="checkbox" name="pp" [(ngModel)]="aud.premium" (ngModelChange)="reset()" /> Premium</label></div> }
              @case ('users') { <label class="field"><span>Emails, mobile numbers or user ids (one per line, up to 500)</span><textarea name="ids" rows="4" [(ngModel)]="aud.identifiers" (ngModelChange)="reset()"></textarea></label> }
              @case ('app_version_below') { <label class="field"><span>Version</span><input name="ver" placeholder="0.2.0" [(ngModel)]="aud.version" (ngModelChange)="reset()" /></label> }
              @case ('all') {}
              @default { <label class="field"><span>Days</span><input name="days" type="number" min="1" max="365" [(ngModel)]="aud.days" (ngModelChange)="reset()" /></label> }
            }
            <label class="check"><input type="checkbox" name="push" [(ngModel)]="msg.push" /> Also send as a push notification</label>
            <div class="toolbar" style="margin-top:14px"><button class="btn ghost" type="submit" [disabled]="!msg.title.trim()">Preview audience</button></div>
          </form>

          <section class="card">
            <h2>Preview</h2>
            <div class="phone"><b>{{ msg.title || 'Title' }}</b><p>{{ msg.body || 'Message text' }}</p>@if (msg.link) { <span class="small muted">Opens {{ msg.link }}</span> }</div>
            @if (count() !== null) {
              <p class="big">{{ n(count()!) }} <span>recipients</span></p>
              @if (unresolved().length) { <p class="notice warn">Not found: {{ unresolved().join(', ') }}</p> }
              <button type="button" class="btn" [disabled]="!count() || sending()" (click)="send()">{{ sending() ? 'Sending…' : 'Send to ' + n(count()!) + ' users' }}</button>
            } @else {
              <p class="muted">Preview the audience to see exactly who will receive this before sending.</p>
            }
          </section>
        </div>
      }

      @if (tab() === 'history') {
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Sent</th><th>Message</th><th>Type</th><th>Audience</th><th class="num">Recipients</th><th class="num">Opened</th><th>Push</th></tr></thead>
          <tbody>@for (b of history(); track b.id) {
            <tr><td>{{ time(b.created_at) }}<span class="cell-sub">{{ b.created_by_email }}</span></td><td><b>{{ b.title }}</b><span class="cell-sub">{{ b.body }}</span></td>
              <td>{{ kindLabel(b.kind) }}</td><td class="small">{{ audienceText(b.audience) }}</td><td class="num">{{ n(b.recipients) }}</td><td class="num">{{ n(b.opened) }}</td><td><ax-pill [value]="b.push_status" /></td></tr>
          } @empty { <tr><td colspan="7" class="empty">Nothing sent yet.</td></tr> }</tbody>
        </table></div>
      }

      @if (tab() === 'templates') {
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Name</th><th>Type</th><th>Title</th><th></th></tr></thead>
          <tbody>@for (t of templates(); track t.id) {
            <tr><td><b>{{ t.name }}</b></td><td>{{ kindLabel(t.kind) }}</td><td>{{ t.title }}<span class="cell-sub">{{ t.body }}</span></td>
              <td>@if (session.can('notifications.templates')) { <button type="button" class="link danger" (click)="deleteTemplate(t)">Delete</button> }</td></tr>
          } @empty { <tr><td colspan="4" class="empty">No templates.</td></tr> }</tbody>
        </table></div>
        @if (session.can('notifications.templates')) {
          <form class="card" style="margin-top:16px" (ngSubmit)="saveTemplate()">
            <h2>New template</h2>
            <div class="grid two">
              <label class="field"><span>Name</span><input name="tn" maxlength="80" [(ngModel)]="tpl.name" required /></label>
              <label class="field"><span>Type</span><select name="tk" [(ngModel)]="tpl.kind">@for (k of kinds; track k.key) { <option [value]="k.key">{{ k.label }}</option> }</select></label>
            </div>
            <label class="field"><span>Title</span><input name="tt" maxlength="120" [(ngModel)]="tpl.title" required /></label>
            <label class="field"><span>Message</span><textarea name="tb" rows="3" maxlength="1000" [(ngModel)]="tpl.body"></textarea></label>
            <label class="field"><span>Open in the app (optional)</span><input name="tl" maxlength="200" placeholder="/money" [(ngModel)]="tpl.link" /></label>
            <button class="btn" type="submit" [disabled]="!tpl.name.trim() || !tpl.title.trim()">Save template</button>
          </form>
        }
      }
    </div>
  `,
  styles: `
    .phone { border: 1px solid var(--nx-line); border-radius: 16px; padding: 12px 14px; background: var(--nx-surface-2); margin-bottom: 14px; }
    .phone p { margin: 4px 0; white-space: pre-wrap; }
    .big { font: 700 32px var(--nx-font-display); margin: 8px 0; } .big span { font: 500 14px var(--nx-font-body); color: var(--nx-muted); }
  `,
})
export class NotificationsPage implements OnInit {
  protected readonly session = inject(Session);
  private readonly toasts = inject(Toasts);
  private readonly dialogs = inject(Dialogs);
  protected readonly kinds = KINDS;
  protected readonly tab = signal<'compose' | 'history' | 'templates'>('history');
  protected readonly templates = signal<Template[]>([]);
  protected readonly history = signal<Broadcast[]>([]);
  protected readonly count = signal<number | null>(null);
  protected readonly unresolved = signal<string[]>([]);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected msg = { kind: 'announcement' as NotificationKind, title: '', body: '', link: '', push: true, template_id: null as string | null };
  protected aud = { type: 'all' as Audience['type'], free: true, premium: true, identifiers: '', days: 30, version: '' };
  protected tpl = { name: '', kind: 'announcement' as NotificationKind, title: '', body: '', link: '' };
  protected readonly n = fmt.num;
  protected readonly time = fmt.time;

  ngOnInit(): void {
    if (this.session.can('notifications.send')) this.tab.set('compose');
    void this.load();
  }

  protected kindLabel(k: string): string {
    return KINDS.find((x) => x.key === k)?.label ?? k;
  }

  protected audienceText(a: Record<string, unknown>): string {
    switch (a['type']) {
      case 'all': return 'All active users';
      case 'plan': return `Plan: ${(a['plans'] as string[]).join(', ')}`;
      case 'users': return `${((a['ids'] ?? a['identifiers']) as string[]).length} selected users`;
      case 'inactive': return `Inactive ${a['days']}+ days`;
      case 'active': return `Active in ${a['days']} days`;
      case 'new': return `Joined in ${a['days']} days`;
      case 'app_version_below': return `App below ${a['version']}`;
      default: return String(a['type']);
    }
  }

  protected reset(): void {
    this.count.set(null);
    this.unresolved.set([]);
  }

  protected useTemplate(id: string): void {
    const t = this.templates().find((x) => x.id === id);
    if (!t) return;
    this.msg = { ...this.msg, kind: t.kind, title: t.title, body: t.body, link: t.link ?? '', template_id: t.id };
    this.reset();
  }

  private audience(): Audience {
    switch (this.aud.type) {
      case 'plan': return { type: 'plan', plans: [this.aud.free && 'free', this.aud.premium && 'premium'].filter(Boolean) as ('free' | 'premium')[] };
      case 'users': return { type: 'users', identifiers: this.aud.identifiers.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean).slice(0, 500) };
      case 'app_version_below': return { type: 'app_version_below', version: this.aud.version.trim() };
      case 'all': return { type: 'all' };
      default: return { type: this.aud.type, days: Number(this.aud.days) };
    }
  }

  protected async preview(): Promise<void> {
    try {
      const r = await this.session.call<{ recipients: number; unresolved: string[] }>('notifications.preview', { audience: this.audience() });
      this.count.set(r.recipients);
      this.unresolved.set(r.unresolved);
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async send(): Promise<void> {
    const n = this.count()!;
    const ok = await this.dialogs.confirm({
      title: `Send to ${fmt.num(n)} users?`,
      message: `“${this.msg.title}”\n\nThis cannot be recalled. It is recorded in the audit log under your name.`,
      confirmLabel: 'Send now',
      typeToConfirm: n >= 100 ? String(n) : undefined,
    });
    if (!ok) return;
    this.sending.set(true);
    try {
      const r = await this.session.call<{ recipients: number; push_status: string }>('notifications.send', {
        kind: this.msg.kind, title: this.msg.title.trim(), body: this.msg.body.trim(), link: this.msg.link.trim() || null,
        audience: this.audience(), template_id: this.msg.template_id, expected_recipients: n, push: this.msg.push,
      });
      this.toasts.show(`Sent to ${fmt.num(r.recipients)} users${r.push_status === 'skipped' ? ' (in-app only)' : ''}.`);
      this.msg = { kind: 'announcement', title: '', body: '', link: '', push: true, template_id: null };
      this.reset();
      await this.load();
      this.tab.set('history');
    } catch (e) {
      this.toasts.error(e);
      this.reset();
    } finally {
      this.sending.set(false);
    }
  }

  protected async saveTemplate(): Promise<void> {
    try {
      await this.session.call('templates.create', { ...this.tpl, name: this.tpl.name.trim(), title: this.tpl.title.trim(), body: this.tpl.body.trim(), link: this.tpl.link.trim() || null });
      this.tpl = { name: '', kind: 'announcement', title: '', body: '', link: '' };
      this.toasts.show('Template saved.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async deleteTemplate(t: Template): Promise<void> {
    if (!(await this.dialogs.confirm({ title: `Delete “${t.name}”?`, message: 'Notifications already sent are not affected.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await this.session.call('templates.delete', { id: t.id });
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  private async load(): Promise<void> {
    try {
      const [t, h] = await Promise.all([this.session.call<Template[]>('templates.list'), this.session.call<Broadcast[]>('notifications.history')]);
      this.templates.set(t);
      this.history.set(h);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
