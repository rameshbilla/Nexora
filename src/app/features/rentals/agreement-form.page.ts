import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { periodsFor } from '../../shared/domain/rentals';
import { BillingCycle, BillingFrequency, LateFeeType, MonthEndFallback, NewRow, Proration, Responsibility } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { ShortDatePipe } from '../../shared/ui/pipes';
import { rupeesInput } from './rental-labels';
import { NewTenantLink, RentalsService } from './rentals.service';

interface TenantPick { tenant_id: string; contact: boolean; share: string }

/** Start (or edit the terms of) a rental agreement: unit, tenants and how they share, billing and late-fee terms. */
@Component({
  selector: 'nx-agreement-form',
  imports: [IonContent, IonIcon, BackHeaderComponent, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="existing() ? 'Edit agreement' : 'New agreement'" fallback="/rentals" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save('active')" novalidate>
          <div class="nx-field"><label for="af-unit">Unit</label>
            <select id="af-unit" [value]="unitId()" (change)="pickUnit($any($event.target).value)" [disabled]="!!existing()">
              <option value="">Choose…</option>
              @for (u of unitChoices(); track u.id) { <option [value]="u.id" [selected]="u.id === unitId()">{{ svc.unitLabel(u.id) }}</option> }
            </select></div>

          @if (!existing()) {
            <fieldset class="rn-group"><legend>Tenants</legend>
              @if (picked().length) {
                <div class="nx-list">
                  @for (p of picked(); track p.tenant_id; let i = $index) {
                    <div class="nx-card tn">
                      <div class="tr">
                        <b>{{ svc.tenant(p.tenant_id)?.full_name }}</b>
                        <button type="button" class="x" (click)="unpick(p.tenant_id)" aria-label="Remove tenant"><ion-icon name="close"></ion-icon></button>
                      </div>
                      <label class="rn-check"><input type="radio" name="primary" [checked]="primary() === p.tenant_id" (change)="primary.set(p.tenant_id)" /> Primary tenant</label>
                      <label class="rn-check"><input type="checkbox" [checked]="p.contact" (change)="setPick(i, { contact: $any($event.target).checked })" /> OK to contact by call / WhatsApp</label>
                      @if (resp() === 'custom') {
                        <div class="nx-field"><label [for]="'af-share' + i">Share ({{ shareBy() === 'pct' ? '%' : '₹' }})</label>
                          <input [id]="'af-share' + i" inputmode="decimal" [value]="p.share" (input)="setPick(i, { share: $any($event.target).value })" /></div>
                      }
                    </div>
                  }
                </div>
              }
              <div class="nx-field"><label for="af-add">Add a tenant you saved</label>
                <select id="af-add" (change)="pick($any($event.target).value); $any($event.target).value = ''">
                  <option value="">Choose…</option>
                  @for (t of freeTenants(); track t.id) { <option [value]="t.id">{{ t.full_name }}@if (t.mobile_number) { · {{ t.mobile_number }} }</option> }
                </select></div>
              <div class="quick">
                <input aria-label="New tenant name" placeholder="Or a new tenant: name" maxlength="120" [value]="qName()" (input)="qName.set($any($event.target).value)" />
                <input aria-label="New tenant mobile" placeholder="Mobile" inputmode="tel" maxlength="15" [value]="qMobile()" (input)="qMobile.set($any($event.target).value)" />
                <button class="nx-btn sm" type="button" (click)="quickAdd()" [disabled]="!qName().trim()">Add</button>
              </div>
              @if (picked().length > 1) {
                <div class="rn-chips wrap" role="radiogroup" aria-label="Who pays">
                  @for (r of resps; track r.key) {
                    <button type="button" role="radio" [class.on]="resp() === r.key" [attr.aria-checked]="resp() === r.key" (click)="resp.set(r.key)">{{ r.label }}</button>
                  }
                </div>
                <p class="hint">{{ respHint() }}</p>
                @if (resp() === 'custom') {
                  <div class="rn-chips">
                    <button type="button" [class.on]="shareBy() === 'pct'" (click)="shareBy.set('pct')">By %</button>
                    <button type="button" [class.on]="shareBy() === 'amt'" (click)="shareBy.set('amt')">By ₹</button>
                  </div>
                }
              }
            </fieldset>
          }

          <fieldset class="rn-group"><legend>Rent and deposit</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="af-rent">Rent (₹ / {{ freq() === 'weekly' ? 'week' : 'month' }})</label><input id="af-rent" inputmode="decimal" [value]="rent()" (input)="rent.set($any($event.target).value)" /></div>
              <div class="nx-field"><label for="af-dep">Deposit (₹)</label><input id="af-dep" inputmode="decimal" [value]="deposit()" (input)="deposit.set($any($event.target).value)" /></div>
            </div>
            <div class="nx-field"><label for="af-depr">Deposit received (₹)</label><input id="af-depr" inputmode="decimal" [value]="depositIn()" (input)="depositIn.set($any($event.target).value)" /></div>
          </fieldset>

          <fieldset class="rn-group"><legend>Dates</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="af-start">Move-in / start</label><input id="af-start" type="date" [value]="start()" (change)="start.set($any($event.target).value)" /></div>
              <div class="nx-field"><label for="af-end">Ends (optional)</label><input id="af-end" type="date" [value]="end()" (change)="end.set($any($event.target).value)" /></div>
            </div>
            <div class="nx-field"><label for="af-first">Bill from (optional)</label><input id="af-first" type="date" [value]="firstBill()" (change)="firstBill.set($any($event.target).value)" />
              <span class="hint">For a rent-free start. Leave empty to bill from move-in.</span></div>
          </fieldset>

          <fieldset class="rn-group"><legend>Billing</legend>
            <div class="rn-chips">
              <button type="button" [class.on]="freq() === 'monthly'" (click)="freq.set('monthly')">Monthly</button>
              <button type="button" [class.on]="freq() === 'weekly'" (click)="freq.set('weekly')">Weekly</button>
            </div>
            @if (freq() === 'monthly') {
              <div class="rn-chips">
                <button type="button" [class.on]="cycle() === 'calendar_month'" (click)="cycle.set('calendar_month')">Calendar month</button>
                <button type="button" [class.on]="cycle() === 'move_in_date'" (click)="cycle.set('move_in_date')">From move-in day</button>
              </div>
              @if (cycle() === 'calendar_month') {
                <div class="nx-grid-2">
                  <div class="nx-field"><label for="af-day">Rent due day</label><input id="af-day" inputmode="numeric" [value]="dueDay()" (input)="dueDay.set(+$any($event.target).value || 1)" /></div>
                  @if (dueDay() > 28) {
                    <div class="nx-field"><label for="af-fb">In short months</label>
                      <select id="af-fb" [value]="fallback()" (change)="fallback.set($any($event.target).value)">
                        <option value="last_day">Last day of month</option><option value="next_month_first">1st of next month</option>
                      </select></div>
                  }
                </div>
              } @else {
                <p class="hint">Each period runs from the move-in date (e.g. 16th to 15th) and rent is due on its first day.</p>
              }
            } @else {
              <p class="hint">Weekly rent is due on the first day of each 7-day period.</p>
            }
            <div class="nx-field"><label for="af-pro">Part periods (move-in / move-out mid-period)</label>
              <select id="af-pro" [value]="proration()" (change)="proration.set($any($event.target).value)">
                <option value="full_period">Charge the full period</option><option value="daily">Charge only the days stayed</option>
              </select></div>
          </fieldset>

          <fieldset class="rn-group"><legend>Late payment</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="af-grace">Grace days</label><input id="af-grace" inputmode="numeric" [value]="grace()" (input)="grace.set(+$any($event.target).value || 0)" /></div>
              <div class="nx-field"><label for="af-lf">Late fee</label>
                <select id="af-lf" [value]="lateType()" (change)="lateType.set($any($event.target).value)">
                  <option value="none">None</option><option value="flat">Fixed amount</option><option value="per_day">Per day late</option><option value="percent">% of unpaid</option>
                </select></div>
            </div>
            @if (lateType() === 'flat' || lateType() === 'per_day') {
              <div class="nx-field"><label for="af-lfa">Late fee (₹{{ lateType() === 'per_day' ? ' per day' : '' }})</label><input id="af-lfa" inputmode="decimal" [value]="lateAmt()" (input)="lateAmt.set($any($event.target).value)" /></div>
            } @else if (lateType() === 'percent') {
              <div class="nx-field"><label for="af-lfp">Late fee (%)</label><input id="af-lfp" inputmode="decimal" [value]="latePct()" (input)="latePct.set($any($event.target).value)" /></div>
            }
            @if (lateType() !== 'none') { <p class="hint">Nexora shows the suggested fee on late rent; you add it yourself if you want to charge it.</p> }
          </fieldset>

          <div class="nx-field"><label for="af-notes">Notes (optional)</label><textarea id="af-notes" rows="2" maxlength="2000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>

          @if (preview().length) {
            <section class="nx-card pv" aria-label="First rent dues">
              <b>First rent dues</b>
              @for (p of preview(); track p.key) {
                <div class="pr"><span>{{ p.start | shortDate }} – {{ p.end | shortDate }}@if (p.partial) { <small>part</small> }</span><span>due {{ p.due | shortDate }} · <b>{{ inr(p.rent) }}</b></span></div>
              }
            </section>
          }
          @if (existing()) { <p class="hint">Rent already created keeps its amount; new terms apply to periods not yet created. For a rent change, use “Revise rent” on the agreement.</p> }

          @if (error(); as e) { <p class="err" role="alert">{{ e }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : existing() ? (existing()!.status === 'draft' ? 'Start agreement' : 'Save changes') : 'Start agreement' }}</button>
          @if (!existing() || existing()!.status === 'draft') {
            <button class="nx-btn outline" type="button" (click)="save('draft')" [disabled]="busy()">Save as draft</button>
          }
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .hint { color: var(--nx-muted); font-size: 12.5px; margin: 0; }
    .tn { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; }
    .tr { display: flex; justify-content: space-between; align-items: center; }
    .x { background: none; border: 0; color: var(--nx-muted); font-size: 20px; cursor: pointer; }
    .quick { display: grid; grid-template-columns: 1.4fr 1fr auto; gap: 6px; }
    .quick input { min-width: 0; font: 400 14px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 10px; }
    .quick .nx-btn { height: auto; }
    .pv { display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
    .pr { display: flex; justify-content: space-between; gap: 8px; }
    .pr small { color: var(--nx-warning); margin-left: 4px; }
  `,
})
export class AgreementFormPage {
  protected readonly svc = inject(RentalsService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);

  readonly id = input<string>();
  /** ?unit= when starting from a unit. */
  readonly unit = input<string>();

  protected readonly resps: ReadonlyArray<{ key: Responsibility; label: string }> = [
    { key: 'joint', label: 'Jointly' }, { key: 'equal', label: 'Equal split' }, { key: 'custom', label: 'Custom split' },
  ];
  protected readonly existing = computed(() => (this.id() ? this.svc.agreement(this.id()!) : undefined));

  protected readonly unitId = signal('');
  protected readonly picked = signal<TenantPick[]>([]);
  protected readonly primary = signal('');
  protected readonly resp = signal<Responsibility>('joint');
  protected readonly shareBy = signal<'pct' | 'amt'>('pct');
  protected readonly qName = signal('');
  protected readonly qMobile = signal('');
  protected readonly rent = signal('');
  protected readonly deposit = signal('');
  protected readonly depositIn = signal('');
  protected readonly start = signal(todayIso());
  protected readonly end = signal('');
  protected readonly firstBill = signal('');
  protected readonly freq = signal<BillingFrequency>('monthly');
  protected readonly cycle = signal<BillingCycle>('calendar_month');
  protected readonly dueDay = signal(5);
  protected readonly fallback = signal<MonthEndFallback>('last_day');
  protected readonly proration = signal<Proration>('full_period');
  protected readonly grace = signal(5);
  protected readonly lateType = signal<LateFeeType>('none');
  protected readonly lateAmt = signal('');
  protected readonly latePct = signal('');
  protected readonly notes = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private filled = false;

  /** Units without a running agreement (plus this agreement's own unit). */
  protected readonly unitChoices = computed(() =>
    this.svc.units().filter(u => u.id === this.unitId() || !this.svc.agreementsOf(u.id).some(a => a.status === 'active')));

  protected readonly freeTenants = computed(() => {
    const taken = new Set(this.picked().map(p => p.tenant_id));
    return this.svc.tenants().filter(t => !taken.has(t.id)).sort((a, b) => a.full_name.localeCompare(b.full_name));
  });

  protected readonly respHint = computed(() => ({
    joint: 'Every tenant is responsible for the whole rent. One due per period; anyone can pay.',
    equal: 'The rent is split equally; any paisa left over goes to the primary tenant.',
    custom: 'Set each tenant’s share. Shares must add up to the full rent (or 100%).',
  })[this.resp()]);

  protected readonly preview = computed(() => {
    const rent = parseRupees(this.rent());
    if (!rent || !this.start()) return [];
    try {
      return periodsFor({ ...this.terms(rent), id: 'preview', status: 'active', ended_on: null }, [], '9999-12-31').slice(0, 3);
    } catch {
      return [];
    }
  });

  constructor() {
    void this.svc.load();
    effect(() => {
      const u = this.unit();
      if (u && !this.unitId()) this.pickUnit(u);
    });
    effect(() => {
      const a = this.existing();
      if (!a || this.filled) return;
      this.filled = true;
      this.unitId.set(a.unit_id);
      this.resp.set(a.responsibility_type);
      this.rent.set(rupeesInput(a.monthly_rent));
      this.deposit.set(rupeesInput(a.deposit_amount));
      this.depositIn.set(rupeesInput(a.deposit_received));
      this.start.set(a.start_date);
      this.end.set(a.end_date ?? '');
      this.firstBill.set(a.first_billing_date ?? '');
      this.freq.set(a.billing_frequency);
      this.cycle.set(a.billing_cycle_type);
      this.dueDay.set(a.rent_due_day);
      this.fallback.set(a.month_end_fallback);
      this.proration.set(a.proration);
      this.grace.set(a.grace_days);
      this.lateType.set(a.late_fee_type);
      this.lateAmt.set(rupeesInput(a.late_fee_amount));
      this.latePct.set(a.late_fee_percent_bps ? String(a.late_fee_percent_bps / 100) : '');
      this.notes.set(a.notes);
    });
  }

  protected inr(p: number): string { return formatInr(p); }

  protected pickUnit(id: string): void {
    this.unitId.set(id);
    const u = this.svc.unit(id);
    if (u && !this.existing()) {
      if (!this.rent() && u.expected_rent) this.rent.set(rupeesInput(u.expected_rent));
      if (!this.deposit() && u.expected_deposit) this.deposit.set(rupeesInput(u.expected_deposit));
    }
  }

  protected pick(id: string): void {
    if (!id || this.picked().some(p => p.tenant_id === id)) return;
    this.picked.update(l => [...l, { tenant_id: id, contact: true, share: '' }]);
    if (!this.primary()) this.primary.set(id);
  }

  protected unpick(id: string): void {
    this.picked.update(l => l.filter(p => p.tenant_id !== id));
    if (this.primary() === id) this.primary.set(this.picked()[0]?.tenant_id ?? '');
  }

  protected setPick(i: number, patch: Partial<TenantPick>): void {
    this.picked.update(l => l.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  }

  protected async quickAdd(): Promise<void> {
    const name = this.qName().trim();
    if (!name) return;
    try {
      const t = await this.svc.saveTenant(null, {
        full_name: name, mobile_number: this.qMobile().trim(), alternate_mobile: '', email: '', permanent_address: '', occupation: '',
        id_proof_type: '', id_proof_last4: '', emergency_contact_name: '', emergency_contact_mobile: '', notes: '',
      });
      this.pick(t.id);
      this.qName.set('');
      this.qMobile.set('');
    } catch (e) {
      void this.toast.error(e);
    }
  }

  private terms(rent: number) {
    return {
      monthly_rent: rent, billing_frequency: this.freq(), billing_cycle_type: this.cycle(), rent_due_day: Math.min(31, Math.max(1, this.dueDay())),
      month_end_fallback: this.fallback(), start_date: this.start(), end_date: this.end() || null, first_billing_date: this.firstBill() || null,
      proration: this.proration(),
    };
  }

  protected async save(status: 'active' | 'draft'): Promise<void> {
    const rent = parseRupees(this.rent()) ?? 0;
    if (!this.unitId()) return this.error.set('Choose the unit.');
    const row: NewRow<'rental_agreements'> = {
      unit_id: this.unitId(), status: this.existing()?.status === 'active' ? 'active' : status, ...this.terms(rent),
      deposit_amount: parseRupees(this.deposit()) ?? 0, deposit_received: parseRupees(this.depositIn()) ?? 0,
      grace_days: this.grace(), late_fee_type: this.lateType(), late_fee_amount: parseRupees(this.lateAmt()) ?? 0,
      late_fee_percent_bps: Math.round((parseFloat(this.latePct()) || 0) * 100), responsibility_type: this.picked().length > 1 ? this.resp() : 'joint',
      ended_on: this.existing()?.ended_on ?? null, end_reason: this.existing()?.end_reason ?? '', notes: this.notes().trim(),
    };
    this.error.set(null);
    this.busy.set(true);
    try {
      let id = this.id();
      if (this.existing()) {
        const { unit_id: _u, responsibility_type: _r, ...patch } = row;
        await this.svc.updateAgreement(id!, patch);
      } else {
        const links: NewTenantLink[] = this.picked().map(p => {
          const v = parseFloat(p.share);
          return {
            tenant_id: p.tenant_id, is_primary: p.tenant_id === this.primary(), contact_permission: p.contact,
            rent_share_bps: this.shareBy() === 'pct' && !isNaN(v) ? Math.round(v * 100) : null,
            rent_share_amount: this.shareBy() === 'amt' ? parseRupees(p.share) : null,
          };
        });
        id = (await this.svc.createAgreement(row, links)).id;
      }
      void this.toast.show(row.status === 'draft' ? 'Draft saved' : 'Agreement saved', 'success');
      void this.nav.navigateForward(['/rentals/agreement', id], { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not save the agreement.');
    } finally {
      this.busy.set(false);
    }
  }
}
