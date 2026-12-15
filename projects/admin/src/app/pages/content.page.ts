import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ago, fmt } from '../core/format';
import { ContentItem } from '../core/models';
import { Session } from '../core/session';
import { Dialogs, errorText, Toasts } from '../core/ui';
import { PillComponent } from '../shared/pill';

type Draft = Pick<ContentItem, 'kind' | 'slug' | 'title' | 'body' | 'status' | 'sort_order'> & { free: boolean; premium: boolean };

const blank = (): Draft => ({ kind: 'faq', slug: '', title: '', body: '', status: 'draft', sort_order: 100, free: true, premium: true });

/** Informational content (FAQs, help articles, banners, policies) delivered to the app. */
@Component({
  selector: 'ax-content',
  imports: [FormsModule, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Content</h1><p>FAQs, help articles, banners and policies shown in the app. Only published items reach users.</p></div>
        <button type="button" class="btn" (click)="edit(null)">New item</button></div>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }

      @if (draftOpen()) {
        <form class="card" (ngSubmit)="save()" style="margin-bottom:16px">
          <h2>{{ editingId() ? 'Edit' : 'New' }} content</h2>
          <div class="grid two">
            <label class="field"><span>Type</span><select name="k" [(ngModel)]="d.kind"><option value="faq">FAQ</option><option value="help_article">Help article</option><option value="banner">Banner</option><option value="policy">Policy</option></select></label>
            <label class="field"><span>Status</span><select name="s" [(ngModel)]="d.status"><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
          </div>
          <label class="field"><span>Title</span><input name="t" maxlength="140" required [(ngModel)]="d.title" /></label>
          <label class="field"><span>Slug (optional, letters, numbers and dashes)</span><input name="sl" maxlength="80" [(ngModel)]="d.slug" /></label>
          <label class="field"><span>Body (plain text or Markdown)</span><textarea name="b" rows="8" maxlength="20000" [(ngModel)]="d.body"></textarea></label>
          <div class="toolbar">
            <label class="check"><input type="checkbox" name="f" [(ngModel)]="d.free" /> Free users</label>
            <label class="check"><input type="checkbox" name="p" [(ngModel)]="d.premium" /> Premium users</label>
            <label class="check">Order <input type="number" name="o" min="0" max="10000" style="width:80px" [(ngModel)]="d.sort_order" /></label>
            <span style="flex:1"></span>
            <button type="button" class="btn ghost" (click)="draftOpen.set(false)">Cancel</button>
            <button class="btn" type="submit" [disabled]="!d.title.trim() || (!d.free && !d.premium)">Save</button>
          </div>
        </form>
      }

      <div class="table-wrap"><table class="data">
        <thead><tr><th>Title</th><th>Type</th><th>Status</th><th>Audience</th><th>Updated</th><th></th></tr></thead>
        <tbody>@for (c of rows(); track c.id) {
          <tr><td><b>{{ c.title }}</b><span class="cell-sub mono">{{ c.slug }}</span></td><td>{{ label(c.kind) }}</td><td><ax-pill [value]="c.status" /></td>
            <td>{{ c.plans.length === 2 ? 'Everyone' : label(c.plans[0]) }}</td><td>{{ ago(c.updated_at) }}</td>
            <td class="acts"><button type="button" class="btn ghost sm" (click)="edit(c)">Edit</button>
              @if (c.status !== 'published') { <button type="button" class="link danger" (click)="remove(c)">Delete</button> }</td></tr>
        } @empty { <tr><td colspan="6" class="empty">No content yet.</td></tr> }</tbody>
      </table></div>
    </div>
  `,
  styles: `.acts { white-space: nowrap; display: flex; gap: 8px; align-items: center; }`,
})
export class ContentPage implements OnInit {
  private readonly session = inject(Session);
  private readonly toasts = inject(Toasts);
  private readonly dialogs = inject(Dialogs);
  protected readonly rows = signal<ContentItem[]>([]);
  protected readonly draftOpen = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected d: Draft = blank();
  protected readonly label = fmt.label;
  protected readonly ago = ago;

  ngOnInit(): void {
    void this.load();
  }

  protected edit(c: ContentItem | null): void {
    this.d = c ? { kind: c.kind, slug: c.slug, title: c.title, body: c.body, status: c.status, sort_order: c.sort_order, free: c.plans.includes('free'), premium: c.plans.includes('premium') } : blank();
    this.editingId.set(c?.id ?? null);
    this.draftOpen.set(true);
  }

  protected async save(): Promise<void> {
    const { free, premium, ...rest } = this.d;
    const body = { ...rest, title: rest.title.trim(), slug: rest.slug.trim() || undefined, sort_order: Number(rest.sort_order), plans: [free && 'free', premium && 'premium'].filter(Boolean) };
    try {
      if (this.editingId()) await this.session.call('content.update', { id: this.editingId(), patch: body });
      else await this.session.call('content.create', body);
      this.draftOpen.set(false);
      this.toasts.show(body.status === 'published' ? 'Published.' : 'Saved.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async remove(c: ContentItem): Promise<void> {
    if (!(await this.dialogs.confirm({ title: `Delete “${c.title}”?`, message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await this.session.call('content.delete', { id: c.id });
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  private async load(): Promise<void> {
    try {
      this.rows.set(await this.session.call<ContentItem[]>('content.list'));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
