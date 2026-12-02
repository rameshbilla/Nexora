import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { parseRupees } from '../../shared/domain/money';
import { NET_WORTH_CATEGORIES, netWorth } from '../../shared/domain/wealth';
import { NetWorthCategory, NetWorthItem, Paise } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-net-worth',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Net worth" fallback="/tabs/finance" />
      <main class="nx-page">
        <section class="nx-hero nw">
          <span class="k">Net worth (what you own − what you owe)</span>
          <span class="nx-amount big">{{ nw().netWorth < 0 ? '−' : '' }}{{ (nw().netWorth < 0 ? -nw().netWorth : nw().netWorth) | inr }}</span>
          <div class="split">
            <span>Assets <b>{{ nw().totalAssets | inr }}</b></span>
            <span>Liabilities <b>{{ nw().totalLiabilities | inr }}</b></span>
          </div>
          @if (nw().totalAssets + nw().totalLiabilities > 0) {
            <span class="ratio" aria-hidden="true"><i [style.width.%]="assetShare()"></i></span>
          }
        </section>

        @if (editing() !== null) {
          <form class="nx-card nx-form" (submit)="$event.preventDefault(); save()" novalidate>
            <h2>{{ editing() ? 'Edit' : 'Add' }} {{ kind() === 'asset' ? 'asset' : 'liability' }}</h2>
            <div class="nx-field"><label for="nw-cat">Type</label>
              <select id="nw-cat" (change)="setCategory($any($event.target).value)">
                @for (c of categoryOptions(); track c.key) { <option [value]="c.key" [selected]="c.key === category()">{{ c.label }}</option> }
              </select></div>
            <div class="nx-field"><label for="nw-name">Name</label><input id="nw-name" [value]="name()" (input)="name.set($any($event.target).value)" maxlength="60" placeholder="SBI FD, Gold chain, Loan to Ravi…" /></div>
            <div class="nx-field"><label for="nw-val">Current value (₹)</label><input id="nw-val" [value]="value()" (input)="value.set($any($event.target).value)" inputmode="decimal" />
              @if (tried() && !valueOk()) { <span class="err">Enter the value in rupees.</span> }</div>
            <div class="nx-grid-2">
              <button class="nx-btn" type="submit">Save</button>
              <button class="nx-btn outline" type="button" (click)="editing.set(null)">Cancel</button>
            </div>
            @if (editing()) { <button class="link danger" type="button" (click)="remove()">Delete</button> }
          </form>
        }

        <div class="nx-section-head"><h2>Assets</h2><button class="link" type="button" (click)="startAdd('asset')">+ Add</button></div>
        <div class="nx-list">
          @for (l of nw().assets; track l.id) {
            @if (l.source === 'manual') {
              <button class="nx-row as-btn" type="button" (click)="edit(l.id)">
                <span class="nx-tile green"><ion-icon [name]="icon(l.category)"></ion-icon></span>
                <span class="body"><span class="title">{{ l.label }}</span><span class="sub">{{ l.detail }} · tap to update</span></span>
                <span class="trail nx-in">{{ l.value | inr }}</span>
              </button>
            } @else {
              <a class="nx-row" [routerLink]="l.link">
                <span class="nx-tile blue"><ion-icon [name]="l.category === 'goal' ? 'flag-outline' : 'business-outline'"></ion-icon></span>
                <span class="body"><span class="title">{{ l.label }}</span><span class="sub">{{ l.detail }}</span></span>
                <span class="trail nx-in">{{ l.value | inr }}</span>
              </a>
            }
          } @empty {
            <p class="nx-muted small">Bank balances appear here once your bank SMS mention an available balance. Add FDs, gold, mutual funds or property with + Add.</p>
          }
        </div>

        <div class="nx-section-head"><h2>Liabilities</h2><button class="link" type="button" (click)="startAdd('liability')">+ Add</button></div>
        <div class="nx-list">
          @for (l of nw().liabilities; track l.id) {
            @if (l.source === 'manual') {
              <button class="nx-row as-btn" type="button" (click)="edit(l.id)">
                <span class="nx-tile red"><ion-icon [name]="icon(l.category)"></ion-icon></span>
                <span class="body"><span class="title">{{ l.label }}</span><span class="sub">{{ l.detail }} · tap to update</span></span>
                <span class="trail nx-out">{{ l.value | inr }}</span>
              </button>
            } @else {
              <a class="nx-row" [routerLink]="l.link">
                <span class="nx-tile red"><ion-icon [name]="l.category === 'card' ? 'card-outline' : 'cash-outline'"></ion-icon></span>
                <span class="body"><span class="title">{{ l.label }}</span><span class="sub">{{ l.detail }}</span></span>
                <span class="trail nx-out">{{ l.value | inr }}</span>
              </a>
            }
          } @empty {
            <p class="nx-muted small">No loans or card dues. Money you borrowed from someone can be added with + Add.</p>
          }
        </div>
        <p class="nx-muted small">Bank balances are the latest "available balance" your bank sent by SMS; card dues and loans are estimates. Update entered values from time to time.</p>
      </main>
    </ion-content>
  `,
  styles: `
    .nw { display: flex; flex-direction: column; gap: 6px; padding-bottom: 16px; }
    .nw .k { font-size: 12.5px; opacity: .9; }
    .big { font-size: 30px; }
    .split { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; opacity: .95; }
    .ratio { height: 8px; border-radius: 999px; background: #ffb3c0; overflow: hidden; margin-top: 4px; }
    .ratio i { display: block; height: 100%; background: #3cf0a0; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .link { background: none; border: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; padding: 0; }
    .link.danger { color: var(--nx-danger); align-self: center; }
    .as-btn { width: 100%; border: 0; font: inherit; text-align: left; cursor: pointer; }
    .small { font-size: 12px; margin: 4px 2px; }
    .err { color: var(--nx-danger); font-size: 12px; }
  `,
})
export class NetWorthPage implements OnInit {
  private readonly svc = inject(FinanceService);
  private readonly store = inject(DataStore);
  private readonly toast = inject(ToastService);

  /** null = form closed, '' = adding, id = editing. */
  readonly editing = signal<string | null>(null);
  readonly kind = signal<'asset' | 'liability'>('asset');
  readonly category = signal<NetWorthCategory>('fd');
  readonly name = signal('');
  readonly value = signal('');
  readonly tried = signal(false);
  readonly valueOk = computed(() => parseRupees(this.value()) !== null);

  readonly nw = computed(() => {
    const accounts = this.svc.accounts();
    const balances = new Map<string, Paise>();
    for (const a of accounts) {
      if (a.account_type === 'credit_card') continue;
      const b = this.svc.reportedBalance(a.id);
      if (b) balances.set(a.id, b.balance);
    }
    const cardDues = new Map(this.svc.cardSummaries().map((c) => [c.card.id, c.outstanding]));
    return netWorth({ accounts, balances, cardDues, loans: this.store.loans.items(), goals: this.store.goals.items(), items: this.store.netWorthItems.items() });
  });
  readonly assetShare = computed(() => {
    const n = this.nw();
    return Math.round((n.totalAssets / Math.max(1, n.totalAssets + n.totalLiabilities)) * 100);
  });
  readonly categoryOptions = computed(() =>
    (Object.entries(NET_WORTH_CATEGORIES) as Array<[NetWorthCategory, (typeof NET_WORTH_CATEGORIES)[NetWorthCategory]]>)
      .filter(([k, v]) => v.kind === this.kind() || k === 'other')
      .map(([key, v]) => ({ key, label: v.label })),
  );

  ngOnInit(): void {
    void this.svc.load();
    void Promise.all([this.store.loans.load(), this.store.goals.load(), this.store.netWorthItems.load(), this.store.messages.load()]);
  }

  icon(cat: string) {
    return NET_WORTH_CATEGORIES[cat as NetWorthCategory]?.icon ?? 'ellipsis-horizontal-outline';
  }

  setCategory(v: string) {
    this.category.set(v as NetWorthCategory);
  }

  startAdd(kind: 'asset' | 'liability') {
    this.kind.set(kind);
    this.category.set(kind === 'asset' ? 'fd' : 'borrowed');
    this.name.set('');
    this.value.set('');
    this.tried.set(false);
    this.editing.set('');
  }

  edit(id: string) {
    const i = this.store.netWorthItems.items().find((x) => x.id === id);
    if (!i) return;
    this.kind.set(i.kind);
    this.category.set(i.category);
    this.name.set(i.name);
    this.value.set(String(i.value / 100));
    this.tried.set(false);
    this.editing.set(id);
  }

  async save(): Promise<void> {
    this.tried.set(true);
    const value = parseRupees(this.value());
    const name = this.name().trim() || NET_WORTH_CATEGORIES[this.category()].label;
    if (value === null) return;
    try {
      const id = this.editing();
      const row: Omit<NetWorthItem, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'> = { kind: this.kind(), category: this.category(), name: name.slice(0, 60), value, note: '' };
      if (id) await this.store.netWorthItems.patch(id, row);
      else await this.store.netWorthItems.add(row);
      this.editing.set(null);
      await this.toast.show('Saved', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async remove(): Promise<void> {
    const id = this.editing();
    if (!id) return;
    try {
      await this.store.netWorthItems.remove(id);
      this.editing.set(null);
      await this.toast.show('Deleted', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
