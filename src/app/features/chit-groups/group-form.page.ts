import { ChangeDetectionStrategy, Component, computed, effect, input, signal, untracked } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { ChitRules, eligibilityText, endDate, rulesText } from '../../shared/domain/chit-group';
import { parseRupees } from '../../shared/domain/money';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { LongDatePipe } from '../../shared/ui/pipes';
import { ChitScreen } from './chit-ui';

/** Every money rule starts unchosen: the owner picks each one from the chit agreement. */
type Draft = { [K in keyof ChitRules]: ChitRules[K] | '' };
const EMPTY = { name: '', code: '', description: '', value: '', members: '', installment: '', months: '', start: '', due: '', auction: '', foreman: '', terms: '', reg_status: 'not_provided', reg_number: '', reg_authority: '', reg_date: '', reg_commencement: '', reg_note: '', commission: '', discount: '', maxDiscount: '' };
type Field = keyof typeof EMPTY;

@Component({
  selector: 'nx-chit-group-form',
  imports: [IonContent, IonIcon, BackHeaderComponent, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <nx-back-header [title]="id() ? 'Edit group' : 'New chit group'" [fallback]="id() ? '/chit-groups/' + id() : '/chit-groups'" />
      <main class="nx-page">
        @let v = f();
        @let r = rules();
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          @if (locked()) { <div class="nx-banner info"><ion-icon name="lock-closed-outline"></ion-icon><span>This group is active. Its amounts, months, rules and terms can no longer change.</span></div> }
          <section class="nx-card stack"><h2>Group</h2>
            <div class="nx-field"><label for="g-name">Group name</label><input id="g-name" maxlength="80" [value]="v.name" (input)="put('name', $event)" /></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="g-code">Group code</label><input id="g-code" maxlength="20" autocapitalize="characters" placeholder="LC-10" [disabled]="locked()" [value]="v.code" (input)="put('code', $event)" /></div>
              <div class="nx-field"><label for="g-fore">Foreman</label><input id="g-fore" maxlength="120" [value]="v.foreman" (input)="put('foreman', $event)" /></div>
            </div>
            <div class="nx-field"><label for="g-desc">Description (members see it)</label><textarea id="g-desc" rows="2" maxlength="1000" [value]="v.description" (input)="put('description', $event)"></textarea></div>
          </section>

          @if (!locked()) {
            <section class="nx-card stack"><h2>Amounts and dates</h2>
              <div class="nx-grid-2">
                <div class="nx-field"><label for="g-val">Total chit value (₹)</label><input id="g-val" inputmode="decimal" [value]="v.value" (input)="put('value', $event)" /></div>
                <div class="nx-field"><label for="g-inst">Monthly instalment (₹)</label><input id="g-inst" inputmode="decimal" [value]="v.installment" (input)="put('installment', $event)" /></div>
                <div class="nx-field"><label for="g-mem">Members</label><input id="g-mem" type="number" min="2" max="200" inputmode="numeric" [value]="v.members" (input)="put('members', $event)" /></div>
                <div class="nx-field"><label for="g-mon">Months</label><input id="g-mon" type="number" min="2" max="200" inputmode="numeric" [value]="v.months" (input)="put('months', $event)" /></div>
                <div class="nx-field"><label for="g-start">Start date</label><input id="g-start" type="date" [value]="v.start" (input)="put('start', $event)" /></div>
                <div class="nx-field"><span class="lb">End date</span><b class="ro">{{ end() | longDate }}</b></div>
                <div class="nx-field"><label for="g-due">Instalment due on day</label><input id="g-due" type="number" min="1" max="31" inputmode="numeric" [value]="v.due" (input)="put('due', $event)" /></div>
                <div class="nx-field"><label for="g-auc">Lifting / auction on day</label><input id="g-auc" type="number" min="1" max="31" inputmode="numeric" [value]="v.auction" (input)="put('auction', $event)" /></div>
              </div>
              @if (mismatch(); as m) {
                <div class="nx-banner warn" data-no-count><ion-icon name="alert-circle-outline"></ion-icon><span>{{ m }}</span></div>
                <label class="check"><input type="checkbox" [checked]="r.allow_mismatch" (change)="rule('allow_mismatch', on($event))" /> My scheme works this way. Allow it.</label>
              }
            </section>

            <section class="nx-card stack"><h2>Money rules</h2>
              <p class="hint">Choose each rule from your chit agreement. Nothing is assumed, and the rules are fixed once the group is active.</p>
              @for (q of choices; track q.key) {
                <div class="nx-field"><label [for]="'r-' + q.key">{{ q.label }}</label>
                  <select [id]="'r-' + q.key" (change)="rule(q.key, $any($event.target).value)"><option value="" [selected]="!r[q.key]">Choose…</option>@for (o of q.options; track o[0]) { <option [value]="o[0]" [selected]="r[q.key] === o[0]">{{ o[1] }}</option> }</select></div>
                @if (q.key === 'discount_method' && r.discount_method === 'fixed') { <div class="nx-field"><label for="g-disc">Discount each month (₹)</label><input id="g-disc" inputmode="decimal" [value]="v.discount" (input)="put('discount', $event)" /></div> }
                @if (q.key === 'discount_method' && r.discount_method === 'bid') { <div class="nx-field"><label for="g-max">Highest discount allowed (% of value, optional)</label><input id="g-max" inputmode="decimal" [value]="v.maxDiscount" (input)="put('maxDiscount', $event)" /></div> }
                @if (q.key === 'commission_type' && r.commission_type && r.commission_type !== 'none') {
                  <div class="nx-field"><label for="g-comm">{{ r.commission_type === 'percent' ? 'Commission (% of chit value)' : 'Commission each month (₹)' }}</label><input id="g-comm" inputmode="decimal" [value]="v.commission" (input)="put('commission', $event)" /></div>
                  <p class="hint">The law limits the foreman’s commission (the 2019 amendment to the Chit Funds Act raised the limit to 7%). Check what applies to you.</p>
                }
              }
              <div class="nx-field"><label for="g-round">Round dividends down to</label><select id="g-round" (change)="rule('round_to', +$any($event.target).value)">@for (o of rounds; track o[0]) { <option [value]="o[0]" [selected]="r.round_to === o[0]">{{ o[1] }}</option> }</select></div>
            </section>

            <section class="nx-card stack"><h2>Who may ask to lift</h2>
              <label class="check"><input type="checkbox" [checked]="r.once" (change)="rule('once', on($event))" /> Each member lifts only once</label>
              <label class="check"><input type="checkbox" [checked]="r.no_overdue" (change)="rule('no_overdue', on($event))" /> No overdue instalments</label>
              <label class="check"><input type="checkbox" [checked]="r.current_month" (change)="rule('current_month', on($event))" /> The current month can be requested</label>
              <div class="nx-grid-2">
                <div class="nx-field"><label for="g-min">Instalments paid first</label><input id="g-min" type="number" min="0" max="200" inputmode="numeric" [value]="r.min_paid" (input)="rule('min_paid', +val($event))" /></div>
                <div class="nx-field"><label for="g-cut">Close requests, days before lifting</label><input id="g-cut" type="number" min="0" max="60" inputmode="numeric" [value]="r.cutoff_days" (input)="rule('cutoff_days', +val($event))" /></div>
                <div class="nx-field"><label for="g-grace">Grace days before overdue</label><input id="g-grace" type="number" min="0" max="60" inputmode="numeric" [value]="r.grace_days" (input)="rule('grace_days', +val($event))" /></div>
              </div>
              <div class="nx-field"><label for="g-rnote">Other conditions (members see them)</label><textarea id="g-rnote" rows="2" maxlength="1000" [value]="r.note" (input)="rule('note', val($event))"></textarea></div>
            </section>
            @if (preview(); as p) {
              <section class="nx-card stack" aria-label="Rules in words" data-no-count><h2>What members will read</h2><ul class="ct-ul">@for (t of p; track $index) { <li>{{ t }}</li> }</ul></section>
            }
            <section class="nx-card stack"><h2>Terms and conditions</h2>
              <div class="nx-field"><label for="g-terms">Terms members accept</label><textarea id="g-terms" rows="6" maxlength="8000" [value]="v.terms" (input)="put('terms', $event)"></textarea></div>
            </section>
          }

          <section class="nx-card stack"><h2>Registration</h2>
            <p class="hint">In India a chit needs the State Government’s sanction and registration before it starts. Nexora only keeps your records. It does not register a chit or replace legal advice.</p>
            @if (!locked()) {
              <div class="nx-field"><label for="g-reg">Status</label><select id="g-reg" (change)="put('reg_status', $event)">@for (o of regs; track o[0]) { <option [value]="o[0]" [selected]="v.reg_status === o[0]">{{ o[1] }}</option> }</select></div>
            }
            @if (v.reg_status === 'registered') {
              <div class="nx-grid-2">
                <div class="nx-field"><label for="g-rno">Sanction / registration no.</label><input id="g-rno" maxlength="80" [value]="v.reg_number" (input)="put('reg_number', $event)" /></div>
                <div class="nx-field"><label for="g-rdt">Date</label><input id="g-rdt" type="date" [value]="v.reg_date" (input)="put('reg_date', $event)" /></div>
              </div>
              <div class="nx-field"><label for="g-rau">Authority</label><input id="g-rau" maxlength="160" placeholder="Registrar of Chits, …" [value]="v.reg_authority" (input)="put('reg_authority', $event)" /></div>
              <div class="nx-field"><label for="g-rcc">Commencement certificate no. (optional)</label><input id="g-rcc" maxlength="80" [value]="v.reg_commencement" (input)="put('reg_commencement', $event)" /></div>
            }
            @if (v.reg_status !== 'not_provided') {
              <div class="nx-field"><label for="g-rnt">{{ v.reg_status === 'exempt' ? 'Why no registration is needed' : 'Notes (only you see them)' }}</label><textarea id="g-rnt" rows="2" maxlength="1000" [value]="v.reg_note" (input)="put('reg_note', $event)"></textarea></div>
            }
            <p class="hint">Attach the certificates on the group’s page after saving.</p>
          </section>
          @if (error(); as e) { <div class="nx-banner err" role="alert" data-no-count><ion-icon name="alert-circle-outline"></ion-icon><span>{{ e }}</span></div> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save as draft' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `.lb { font-size: 13px; color: var(--nx-muted); } .ro { font: 600 15px var(--nx-font-display); padding: 12px 0; }`,
})
export class ChitGroupFormPage extends ChitScreen {
  readonly id = input<string>();
  readonly f = signal({ ...EMPTY });
  readonly rules = signal<Draft>({ scheme_type: '', discount_method: '', discount_amount: 0, commission_type: '', commission_bps: 0, commission_amount: 0, dividend_method: '', dividend_to: '', dividend_use: '', payout_method: '', round_to: 100, max_discount_bps: null, allow_mismatch: false,
    once: true, no_overdue: false, min_paid: 0, cutoff_days: 0, current_month: false, grace_days: 0, note: '' });
  readonly group = computed(() => (this.id() ? this.svc.group(this.id()!) : undefined));
  readonly locked = computed(() => this.group()?.status === 'active');
  private filled = false;

  readonly choices: { key: 'scheme_type' | 'discount_method' | 'commission_type' | 'dividend_method' | 'dividend_to' | 'dividend_use' | 'payout_method'; label: string; options: [string, string][] }[] = [
    { key: 'scheme_type', label: 'How the member is chosen', options: [['auction', 'Auction or sealed bids'], ['rotation', 'Fixed rotation'], ['draw', 'Draw'], ['custom', 'Custom (any method, recorded each month)']] },
    { key: 'discount_method', label: 'Discount', options: [['bid', 'The winning bid'], ['fixed', 'The same amount every month'], ['none', 'No discount']] },
    { key: 'commission_type', label: 'Foreman’s commission', options: [['percent', 'Percentage of the chit value'], ['fixed', 'Fixed amount'], ['none', 'No commission']] },
    { key: 'dividend_method', label: 'Dividend', options: [['after_commission', 'Discount less commission, shared equally'], ['full_discount', 'The full discount, shared equally'], ['manual', 'I enter it each month'], ['none', 'No dividend']] },
    { key: 'dividend_to', label: 'Who shares the dividend', options: [['all', 'All members'], ['not_lifted', 'Only members who have not lifted']] },
    { key: 'dividend_use', label: 'How the dividend is given', options: [['next_month', 'Taken off the next month’s instalment'], ['same_month', 'Taken off the same month’s instalment'], ['paid_separately', 'Paid separately']] },
    { key: 'payout_method', label: 'Payout to the member', options: [['less_discount', 'Chit value less discount'], ['less_discount_commission', 'Chit value less discount and commission'], ['manual', 'I enter it each month']] },
  ];
  readonly rounds: [number, string][] = [[1, '1 paisa'], [100, '₹1'], [1000, '₹10']];
  readonly regs: [string, string][] = [['not_provided', 'Not recorded yet'], ['registered', 'Registered / sanctioned'], ['exempt', 'Registration not needed']];

  readonly end = computed(() => { const { start, months } = this.f(); return start && +months >= 2 ? endDate(start, Math.floor(+months)) : null; });
  readonly mismatch = computed(() => {
    const v = this.f();
    const value = parseRupees(v.value), inst = parseRupees(v.installment);
    if (!value || !inst || !+v.members || !+v.months) return null;
    if (inst * +v.members !== value) return `${v.members} members × ₹${v.installment} is not the chit value.`;
    return +v.members !== +v.months ? 'The number of months is not the number of members, so not everyone lifts once.' : null;
  });
  readonly preview = computed(() => { const r = this.cleanRules(); return typeof r === 'string' ? null : [...rulesText(r), ...eligibilityText(r)]; });

  constructor() {
    super();
    effect(() => {
      const g = this.group();
      if (!g || this.filled) return;
      this.filled = true;
      untracked(() => {
        const rs = (p: number) => String(p / 100);
        this.f.set({ name: g.name, code: g.code, description: g.description, value: rs(g.chit_value), members: String(g.members_count), installment: rs(g.installment), months: String(g.months), start: g.start_date, due: String(g.due_day), auction: String(g.auction_day), foreman: g.foreman_name, terms: g.terms,
          reg_status: g.reg_status, reg_number: g.reg_number, reg_authority: g.reg_authority, reg_date: g.reg_date ?? '', reg_commencement: g.reg_commencement, reg_note: g.reg_note,
          commission: g.rules.commission_type === 'percent' ? rs(g.rules.commission_bps) : rs(g.rules.commission_amount), discount: rs(g.rules.discount_amount), maxDiscount: g.rules.max_discount_bps ? rs(g.rules.max_discount_bps) : '' });
        this.rules.set({ ...g.rules });
      });
    });
  }

  put(k: Field, ev: Event): void {
    this.f.update((v) => ({ ...v, [k]: this.val(ev) }));
  }
  rule(k: keyof ChitRules, v: unknown): void {
    this.rules.update((r) => ({ ...r, [k]: v }) as Draft);
  }

  /** The rules ready to send, or what is missing. */
  private cleanRules(): ChitRules | string {
    const r = this.rules(), v = this.f();
    const missing = this.choices.find((c) => !r[c.key]);
    if (missing) return `Choose: ${missing.label.toLowerCase()}.`;
    const amount = (s: string) => parseRupees(s) ?? 0;
    const comm = amount(v.commission);
    if (r.commission_type !== 'none' && comm <= 0) return 'Enter the commission.';
    if (r.commission_type === 'percent' && comm > 50_00) return 'The commission percentage is too high.';
    if (r.discount_method === 'fixed' && amount(v.discount) <= 0) return 'Enter the fixed discount.';
    const max = r.discount_method === 'bid' && v.maxDiscount.trim() ? amount(v.maxDiscount) : null;
    if (max !== null && (max < 1 || max > 100_00)) return 'The highest discount must be between 0.01% and 100%.';
    return { ...(r as ChitRules), commission_bps: r.commission_type === 'percent' ? comm : 0, commission_amount: r.commission_type === 'fixed' ? comm : 0, discount_amount: r.discount_method === 'fixed' ? amount(v.discount) : 0, max_discount_bps: max };
  }

  async save(): Promise<void> {
    const v = this.f();
    const value = parseRupees(v.value), inst = parseRupees(v.installment), rules = this.cleanRules();
    const whole = (s: string, lo: number, hi: number) => Number.isInteger(+s) && +s >= lo && +s <= hi && s !== '';
    const bad = !v.name.trim() ? 'Enter the group name.' : this.locked() ? null
      : !/^[a-z0-9][a-z0-9-]{1,19}$/i.test(v.code.trim()) ? 'The group code needs 2 to 20 letters, numbers or dashes.' : !value || value < 0 ? 'Enter the chit value.' : !inst || inst < 0 ? 'Enter the monthly instalment.'
      : !whole(v.members, 2, 200) ? 'Enter 2 to 200 members.' : !whole(v.months, 2, 200) ? 'Enter 2 to 200 months.' : !v.start ? 'Choose the start date.' : !whole(v.due, 1, 31) ? 'Enter the due day, 1 to 31.' : !whole(v.auction, 1, 31) ? 'Enter the lifting day, 1 to 31.'
      : typeof rules === 'string' ? rules : null;
    if (bad) return this.error.set(bad);
    let id = '';
    const ok = await this.act(async () => {
      id = await this.svc.saveGroup({ ...(this.id() ? { id: this.id() } : {}), name: v.name, code: v.code, description: v.description, foreman_name: v.foreman, chit_value: value, installment: inst, members_count: +v.members, months: +v.months, start_date: v.start, due_day: +v.due, auction_day: +v.auction,
        rules, terms: v.terms, reg_status: v.reg_status, reg_number: v.reg_number, reg_authority: v.reg_authority, reg_date: v.reg_date, reg_commencement: v.reg_commencement, reg_note: v.reg_note });
    }, this.id() ? 'Group saved' : 'Draft saved');
    if (!ok) return;
    if (this.id()) await this.back('/chit-groups/' + id);
    else await this.nav.navigateForward(['/chit-groups', id], { replaceUrl: true });
  }
}
