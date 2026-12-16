import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { isExpenseFullyPaid } from '../../../shared/domain/trip/balances';
import { TripActivity, TripExpense, TripReceipt } from '../../../shared/models/trips';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { TripStore } from '../state/trip.store';
import { tripErrorMessage } from '../ui/errors';
import { category, dateTime, methodLabel, stampNow, toLocalInput } from '../ui/format';

@Component({
  selector: 'nx-expense-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Expense" [fallback]="'/trips/' + id() + '/expenses'">
        @if (e() && canChange()) {
          <a class="nx-icon-btn" [routerLink]="['/trips', id(), 'expenses', eid(), 'edit']" aria-label="Edit expense"><ion-icon name="create-outline"></ion-icon></a>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (e(); as x) {
          <section class="nx-card head">
            <span [class]="'nx-tile ' + cat(x).color"><ion-icon [name]="cat(x).icon"></ion-icon></span>
            <h1>{{ x.title }}</h1>
            <span class="nx-amount big">{{ s.money(x.amount_base) }}</span>
            @if (x.currency !== s.currency()) { <span class="nx-muted small">{{ s.money(x.amount, x.currency) }} at {{ x.fx_rate }} {{ s.currency() }}/{{ x.currency }}{{ x.fx_at ? ', rate set ' + when(x.fx_at) : '' }}</span> }
            <span class="nx-muted">{{ cat(x).label }} · {{ when(x.spent_at) }}</span>
            @if (x.deleted_at) { <span class="nx-pill bad">Deleted</span> }
            @else if (!fullyPaid()) { <span class="nx-pill warn">Not paid yet: not in balances</span> }
            @if (s.isPending(x.id)) { <span class="nx-pill info">Waiting to sync</span> }
          </section>

          @if (!fullyPaid() && canChange() && !x.deleted_at) {
            <section class="nx-card markpaid">
              <div class="nx-grid-2">
                <div class="nx-field"><label for="ed-paid">Paid on</label><input id="ed-paid" type="date" [value]="paidAt().slice(0, 10)" (change)="paidAt.set($any($event.target).value ? $any($event.target).value + paidAt().slice(10) : '')" /></div>
                <div class="nx-field"><label>&nbsp;</label><button class="nx-btn sm" type="button" (click)="markPaid(x)" [disabled]="busy()">Mark as paid</button></div>
              </div>
            </section>
          }

          <section class="nx-card">
            <h2>Paid by</h2>
            <ul class="rows">
              @for (p of x.payers; track p.member_id) {
                <li>
                  <span class="who"><b>{{ s.name(p.member_id) }}</b>
                    <small class="nx-muted">{{ p.status === 'paid' ? methodLabel(p.method) + ' · paid ' + when(p.paid_at!) : 'Not paid yet' }}{{ p.reference ? ' · Ref ' + p.reference : '' }}</small></span>
                  <b class="nx-amount">{{ s.money(p.amount_base) }}</b>
                </li>
              }
            </ul>
          </section>

          <section class="nx-card">
            <h2>Shared by {{ x.splits.length }} · {{ splitLabel(x) }}</h2>
            <ul class="rows">
              @for (sp of x.splits; track sp.member_id) {
                <li><span class="who"><b>{{ s.name(sp.member_id) }}</b>@if (inputText(x, sp.input); as t) { <small class="nx-muted">{{ t }}</small> }</span><b class="nx-amount">{{ s.money(sp.share_base) }}</b></li>
              }
            </ul>
            @if (excluded().length) { <p class="nx-muted small">Not included: {{ excluded().join(', ') }}</p> }
          </section>

          @if (x.notes || x.location || x.reference) {
            <dl class="nx-card nx-kv">
              @if (x.location) { <dt>Location</dt><dd>{{ x.location }}</dd> }
              @if (x.reference) { <dt>Reference</dt><dd>{{ x.reference }}</dd> }
              @if (x.notes) { <dt>Notes</dt><dd>{{ x.notes }}</dd> }
            </dl>
          }

          <section class="nx-card">
            <h2>Receipts</h2>
            <div class="receipts">
              @for (r of receipts(); track r.id) {
                <div class="rc">
                  <button type="button" class="open" (click)="open(r)"><ion-icon [name]="r.mime_type === 'application/pdf' ? 'document-text-outline' : 'image-outline'"></ion-icon> View {{ r.mime_type === 'application/pdf' ? 'PDF' : 'photo' }}</button>
                  @if (canChange()) { <button type="button" class="nx-icon-btn" (click)="hide(r)" aria-label="Remove receipt"><ion-icon name="trash-outline"></ion-icon></button> }
                </div>
              } @empty { <span class="nx-muted small">No receipt attached.</span> }
            </div>
            @if (canChange() && !x.deleted_at) {
              <label class="file" for="ed-receipt"><ion-icon name="camera-outline"></ion-icon> {{ uploading() ? 'Uploading…' : 'Attach a receipt' }}
                <input id="ed-receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" hidden (change)="attach($event)" [disabled]="uploading()" /></label>
            }
          </section>

          <section class="nx-card">
            <h2>History</h2>
            <ol class="hist">
              @for (h of history(); track h.id) {
                <li><b>{{ h.actor_name || 'Someone' }}</b> {{ verb(h) }} <span class="nx-muted">· {{ when(h.created_at) }}</span>
                  @for (c of changes(h); track c) { <div class="chg nx-muted">{{ c }}</div> }
                </li>
              } @empty { <li class="nx-muted">No history recorded.</li> }
            </ol>
          </section>

          @if (canChange() && !x.deleted_at) {
            @if (confirmDelete()) {
              <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm delete">
                <p>Delete “{{ x.title }}”? It will be removed from everyone's balances. The record stays in the trip history.</p>
                <div class="nx-grid-2">
                  <button class="nx-btn danger" type="button" (click)="remove(x)" [disabled]="busy()">Delete</button>
                  <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
                </div>
              </div>
            } @else {
              <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete expense</button>
            }
          }
        } @else if (!s.loading()) {
          <nx-empty-state icon="receipt-outline" title="Expense not found" text="It may have been deleted." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    h1 { font: 600 18px var(--nx-font-display); margin: 4px 0 0; text-align: center; }
    h2 { font: 600 14.5px var(--nx-font-display); margin: 0 0 10px; }
    .head { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; }
    .big { font-size: 28px; }
    .small { font-size: 12px; }
    .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .rows li { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .who { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 14px; }
    .who small { font-size: 11.5px; }
    .receipts { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
    .rc { display: flex; justify-content: space-between; align-items: center; }
    .open { display: inline-flex; gap: 8px; align-items: center; background: var(--nx-surface-2); border: 0; border-radius: 10px; padding: 8px 12px; font: 500 13px var(--nx-font-body); color: var(--nx-primary); cursor: pointer; }
    .file { display: inline-flex; gap: 8px; align-items: center; color: var(--nx-primary); font-size: 13.5px; cursor: pointer; }
    .hist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
    .chg { font-size: 12px; margin-top: 2px; }
    .markpaid .nx-btn { height: 46px; width: 100%; }
    .warnbox p { margin: 0 0 12px; }
  `,
})
export class ExpenseDetailPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  readonly eid = input.required<string>();
  readonly busy = signal(false);
  readonly uploading = signal(false);
  readonly confirmDelete = signal(false);
  readonly paidAt = signal(toLocalInput());
  readonly methodLabel = methodLabel;

  readonly e = computed(() => this.s.expense(this.eid()));
  readonly fullyPaid = computed(() => (this.e() ? isExpenseFullyPaid(this.e()!) : true));
  readonly canChange = computed(() => {
    const x = this.e();
    return !!x && this.s.canEdit() && (this.s.isAdmin() || x.created_by === this.s.me()?.user_id);
  });
  readonly receipts = computed(() => this.s.receipts().filter((r) => r.expense_id === this.eid()));
  readonly history = computed(() => this.s.activity().filter((a) => a.entity_id === this.eid()));
  readonly excluded = computed(() => {
    const x = this.e();
    if (!x) return [];
    return this.s.activeMembers().filter((m) => !x.splits.some((sp) => sp.member_id === m.id)).map((m) => m.display_name);
  });

  ngOnInit(): void {
    void this.s.open(this.id());
  }

  cat(x: TripExpense) {
    return category(x.category);
  }

  when(iso: string) {
    return dateTime(iso);
  }

  splitLabel(x: TripExpense) {
    return { equal: 'split equally', exact: 'by amount', percent: 'by percentage', shares: 'by shares' }[x.split_method];
  }

  inputText(x: TripExpense, input: number | null): string | null {
    if (input === null) return null;
    if (x.split_method === 'percent') return `${(input / 100).toFixed(2)}%`;
    if (x.split_method === 'shares') return `${input / 100} share${input === 100 ? '' : 's'}`;
    if (x.split_method === 'exact' && x.currency !== this.s.currency()) return this.s.money(input, x.currency);
    return null;
  }

  verb(h: TripActivity) {
    return { expense_added: 'added this expense', expense_updated: 'edited it', expense_deleted: 'deleted it' }[h.action] ?? h.action.replace(/_/g, ' ');
  }

  /** Human-readable list of what an edit changed. */
  changes(h: TripActivity): string[] {
    if (h.action !== 'expense_updated' || !h.before || !h.after) return [];
    const b = h.before;
    const a = h.after;
    const out: string[] = [];
    if (b['title'] !== a['title']) out.push(`Title: ${b['title']} → ${a['title']}`);
    if (b['amount_base'] !== a['amount_base']) out.push(`Amount: ${this.s.money(Number(b['amount_base']))} → ${this.s.money(Number(a['amount_base']))}`);
    if (b['category'] !== a['category']) out.push(`Category: ${category(b['category'] as TripExpense['category']).label} → ${category(a['category'] as TripExpense['category']).label}`);
    if (b['spent_at'] !== a['spent_at'] && new Date(String(b['spent_at'])).getTime() !== new Date(String(a['spent_at'])).getTime()) out.push(`Date: ${dateTime(String(b['spent_at']))} → ${dateTime(String(a['spent_at']))}`);
    if (b['split_method'] !== a['split_method']) out.push(`Split: ${b['split_method']} → ${a['split_method']}`);
    const people = (v: unknown) => JSON.stringify(((v as { member_id: string; share_base: number }[]) ?? []).map((x) => [x.member_id, x.share_base]).sort());
    if (people(b['splits']) !== people(a['splits'])) out.push('Shares changed');
    const pay = (v: unknown) => JSON.stringify(((v as { member_id: string; amount_base: number; status: string }[]) ?? []).map((x) => [x.member_id, x.amount_base, x.status]).sort());
    if (pay(b['payers']) !== pay(a['payers'])) out.push('Payment details changed');
    return out;
  }

  async markPaid(x: TripExpense) {
    const when = this.paidAt() ? new Date(stampNow(this.paidAt())).toISOString() : null;
    if (!when) return;
    this.busy.set(true);
    try {
      await this.s.saveExpense({
        id: x.id,
        baseVersion: x.version,
        title: x.title,
        category: x.category,
        notes: x.notes,
        spentAt: x.spent_at,
        location: x.location,
        reference: x.reference,
        draft: {
          amount: x.amount,
          currency: x.currency,
          fxRate: x.fx_rate,
          payers: x.payers.map((p) => ({ memberId: p.member_id, amount: p.amount, status: 'paid', paidAt: p.paid_at ?? when, method: p.method, reference: p.reference })),
          splitMethod: x.split_method,
          participants: x.splits.map((sp) => ({ memberId: sp.member_id, value: sp.input })),
        },
      });
      await this.toast.show('Marked as paid. Balances updated.', 'success');
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(x: TripExpense) {
    this.busy.set(true);
    try {
      const r = await this.s.deleteExpense(x);
      await this.toast.show(r === 'queued' ? 'Deleted offline. It will sync when you are back online.' : 'Expense deleted', 'success');
      await this.router.navigate(['/trips', this.id(), 'expenses'], { replaceUrl: true });
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    } finally {
      this.busy.set(false);
    }
  }

  async attach(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    this.uploading.set(true);
    try {
      await this.s.addReceipt(f, { expense_id: this.eid() });
      await this.toast.show('Receipt attached', 'success');
    } catch (e) {
      await this.toast.show(tripErrorMessage(e, 'Could not upload the receipt.'), 'error');
    } finally {
      this.uploading.set(false);
    }
  }

  async open(r: TripReceipt) {
    try {
      window.open(await this.s.fileUrl(r.storage_path), '_blank');
    } catch (e) {
      await this.toast.show(tripErrorMessage(e, 'Could not open the file.'), 'error');
    }
  }

  async hide(r: TripReceipt) {
    try {
      await this.s.hideReceipt(r.id);
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    }
  }
}
