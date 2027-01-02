import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { CHIT_PAY_LABEL, chitCalc, ChitMethod, ChitPayMode, dividendMembers, METHOD_NAME, methodsOf } from '../../shared/domain/chit-group';
import { parseRupees } from '../../shared/domain/money';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../shared/ui/pipes';
import { FinanceFilesComponent } from '../money/shared/finance-files.component';
import { FinanceFilesService } from '../money/shared/finance-files.service';
import { ChitScreen } from './chit-ui';

/** A month's official result: draft, check, publish; later corrections keep the old figures in the history. */
@Component({
  selector: 'nx-chit-result',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, InrPipe, LongDatePipe, FinanceFilesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <nx-back-header title="Official result" [fallback]="'/chit-groups/' + id() + '?tab=lifting'" />
      <main class="nx-page">
        @if (c(); as x) {
          @let res = saved();
          @let v = f();
          <div class="rowx"><div class="grow"><h2>{{ g()!.name }}</h2><p class="hint">{{ month(x.month) }}, month {{ x.month_no }} of {{ g()!.months }}</p></div>
            <span [class]="'nx-pill ' + (res?.status === 'published' ? 'ok' : 'warn')">{{ res ? (res.status === 'published' ? 'Published' : 'Draft, members cannot see it') : 'Not recorded' }}</span></div>
          @if (res?.status === 'published' && !fixing()) {
            <section class="nx-card"><dl class="nx-kv wide"><dt>Member</dt><dd>{{ name(res!.member_id) }}</dd><dt>Date</dt><dd>{{ res!.result_date | longDate }}</dd><dt>Method</dt><dd>{{ method[res!.method] }}</dd><dt>Discount</dt><dd>{{ res!.discount | inr }}</dd><dt>Commission</dt><dd>{{ res!.commission | inr }}</dd>
              <dt>Dividend</dt><dd>{{ res!.dividend_each | inr }} × {{ res!.dividend_members.length }} = {{ res!.dividend_total | inr }}</dd>@if (res!.calc.left_over) { <dt>Left over</dt><dd>{{ res!.calc.left_over | inr }}</dd> }<dt>Net payout</dt><dd>{{ res!.net_payout | inr }}</dd>
              @if (res!.remarks) { <dt>Remarks</dt><dd>{{ res!.remarks }}</dd> } @if (res!.version > 1) { <dt>Corrected</dt><dd>{{ res!.correction_reason }} (version {{ res!.version }})</dd> }</dl></section>
            <section class="nx-card stack"><h2>Payout to the member</h2>
              @let p = pay();
              <div class="nx-segment" role="radiogroup" aria-label="Payout status"><button type="button" role="radio" [class.active]="p.status === 'pending'" [attr.aria-checked]="p.status === 'pending'" (click)="putPay({ status: 'pending' })">Not paid yet</button><button type="button" role="radio" [class.active]="p.status === 'paid'" [attr.aria-checked]="p.status === 'paid'" (click)="putPay({ status: 'paid' })">Paid</button></div>
              @if (p.status === 'paid') {
                <div class="nx-grid-2"><div class="nx-field"><label for="rp-date">Paid on</label><input id="rp-date" type="date" [min]="res!.result_date" [max]="today" [value]="p.date" (input)="putPay({ date: val($event) })" /></div>
                  <div class="nx-field"><label for="rp-how">Method</label><select id="rp-how" (change)="putPay({ method: $any(val($event)) })"><option value="" [selected]="!p.method">Choose…</option>@for (m of ways; track m.key) { <option [value]="m.key" [selected]="m.key === p.method">{{ m.label }}</option> }</select></div></div>
                <div class="nx-field"><label for="rp-ref">Reference</label><input id="rp-ref" maxlength="60" [value]="p.ref" (input)="putPay({ ref: val($event) })" /></div>
              }
              @if (error(); as e) { <p class="bad" role="alert">{{ e }}</p> }
              <button class="nx-btn sm" type="button" [disabled]="busy()" (click)="savePay()">{{ busy() ? 'Saving…' : 'Save payout' }}</button>
            </section>
            <button class="nx-btn outline" type="button" (click)="fixing.set(true); error.set(null)">Correct this result</button>
          } @else {
            @if (fixing()) { <div class="nx-banner warn"><ion-icon name="alert-circle-outline"></ion-icon><span>Members are told about the correction, and the old figures stay in the history. Instalments change if the dividend changes.@if (g()!.rules.dividend_to === 'not_lifted') { Check the later months too: their dividends depend on who lifted here. }</span></div> }
            <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
              <div class="nx-field"><label for="rs-mem">Member who lifted</label><select id="rs-mem" (change)="put('member', $event)"><option value="" [selected]="!v.member">Choose…</option>@for (m of free(); track m.id) { <option [value]="m.id" [selected]="m.id === v.member">{{ m.member_no }}. {{ m.full_name }}</option> }</select></div>
              @if (x.member_id && !res) { <p class="hint">{{ name(x.member_id) }} is {{ x.selection === 'confirmed' ? 'confirmed' : 'planned' }} for this month.</p> }
              <div class="nx-grid-2"><div class="nx-field"><label for="rs-date">Result date</label><input id="rs-date" type="date" [min]="x.month" [max]="today" [value]="v.date" (input)="put('date', $event)" /></div>
                <div class="nx-field"><label for="rs-how">Method</label><select id="rs-how" (change)="put('method', $event)">@for (m of methods(); track m) { <option [value]="m" [selected]="m === v.method">{{ method[m] }}</option> }</select></div></div>
              @if (g()!.rules.discount_method === 'bid') { <div class="nx-field"><label for="rs-disc">Winning bid / discount (₹)</label><input id="rs-disc" inputmode="decimal" [value]="v.discount" (input)="put('discount', $event)" /></div> }
              @if (g()!.rules.dividend_method === 'manual') { <div class="nx-field"><label for="rs-div">Dividend for each member (₹)</label><input id="rs-div" inputmode="decimal" [value]="v.dividend" (input)="put('dividend', $event)" /></div> }
              @if (g()!.rules.payout_method === 'manual') { <div class="nx-field"><label for="rs-pay">Net payout (₹)</label><input id="rs-pay" inputmode="decimal" [value]="v.payout" (input)="put('payout', $event)" /></div> }
              @if (calc(); as k) {
                @if ('error' in k) { <p class="hint" data-no-count>{{ k.error }}</p> }
                @else {
                  <section class="nx-card" aria-label="Calculation" data-no-count><div class="nx-section-head"><h2>Worked out from your rules</h2></div><dl class="nx-kv wide"><dt>Chit value</dt><dd>{{ k.value | inr }}</dd><dt>Discount</dt><dd>{{ k.discount | inr }}</dd><dt>Commission</dt><dd>{{ k.commission | inr }}</dd><dt>Dividend</dt><dd>{{ k.dividend_each | inr }} × {{ k.sharing }} = {{ k.dividend_total | inr }}</dd><dt>Net payout</dt><dd><b>{{ k.net_payout | inr }}</b></dd>
                    @if (k.left_over) { <dt>Left over</dt><dd>{{ k.left_over | inr }}</dd> }</dl>@if (k.left_over) { <p class="hint">Left over is what your rules give to nobody, such as rounding. Decide under your agreement what happens to it.</p> }</section>
                }
              }
              <div class="nx-field"><label for="rs-rem">Remarks (only you see them)</label><textarea id="rs-rem" rows="2" maxlength="1000" [value]="v.remarks" (input)="put('remarks', $event)"></textarea></div>
              @if (fixing()) { <div class="nx-field"><label for="rs-why">Reason for the correction</label><input id="rs-why" maxlength="300" [value]="v.reason" (input)="put('reason', $event)" /></div> }
              @if (error(); as e) { <div class="nx-banner err" role="alert" data-no-count><ion-icon name="alert-circle-outline"></ion-icon><span>{{ e }}</span></div> }
              <button class="nx-btn" [class.outline]="!!res && !fixing()" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : fixing() ? 'Save correction' : 'Save draft' }}</button>
            </form>
            @if (fixing()) { <button class="nx-btn ghost" type="button" (click)="fixing.set(false); error.set(null)">Keep it as it is</button> }
            @if (res && !fixing()) {
              <section class="nx-card stack"><h2>Publish</h2><p class="hint">Saved draft: {{ name(res.member_id) }}, payout {{ res.net_payout | inr }}. Publishing makes it the official result. Members see it at once, and open requests for this month are closed.</p>
                <button class="nx-btn" type="button" [disabled]="busy() || changed()" (click)="publish(res.id)">{{ busy() ? 'Please wait…' : 'Publish official result' }}</button>@if (changed()) { <p class="hint">Save the draft first.</p> }</section>
            }
          }
          @if (res) { <section class="nx-card"><nx-finance-files type="chit_result" [entityId]="res.id" label="Documents" hint="Attach the minutes or payout proof as a photo or PDF" /></section> }
        } @else if (!svc.loaded()) { <nx-skeleton-list /> } @else { <nx-empty-state icon="calendar-outline" title="Month not found" /> }
      </main>
    </ion-content>
  `,
  styles: `.bad { margin: 0; color: var(--nx-danger); font-size: 13.5px; }`,
})
export class ChitResultPage extends ChitScreen {
  readonly id = input('');
  readonly cid = input('');
  readonly method = METHOD_NAME;
  readonly ways = (Object.keys(CHIT_PAY_LABEL) as ChitPayMode[]).map((key) => ({ key, label: CHIT_PAY_LABEL[key] }));
  readonly f = signal({ member: '', date: '', method: '' as ChitMethod | '', discount: '', dividend: '', payout: '', remarks: '', reason: '' });
  readonly pay = signal<{ status: 'pending' | 'paid'; date: string; method: ChitPayMode | ''; ref: string }>({ status: 'pending', date: '', method: '', ref: '' });
  readonly fixing = signal(false);
  readonly changed = signal(false);
  private from = '';

  readonly g = computed(() => this.svc.group(this.id()));
  readonly c = computed(() => this.g()?.cycles.find((x) => x.id === this.cid()));
  readonly saved = computed(() => this.g()?.results.find((r) => r.cycle_id === this.cid()));
  readonly methods = computed(() => methodsOf(this.g()!.rules.scheme_type));
  /** Without members who lifted in another month, when the rule is once each. */
  readonly free = computed(() => { const g = this.g()!; const gone = new Set(g.rules.once ? g.results.filter((r) => r.cycle_id !== this.cid()).map((r) => r.member_id) : []); return g.members.filter((m) => !gone.has(m.id)); });
  private readonly figures = computed(() => {
    const v = this.f(), r = this.g()!.rules;
    return { discount: r.discount_method === 'bid' ? parseRupees(v.discount) : r.discount_method === 'fixed' ? r.discount_amount : 0, dividend: r.dividend_method === 'manual' ? parseRupees(v.dividend) : null, payout: r.payout_method === 'manual' ? parseRupees(v.payout) : null };
  });
  readonly calc = computed(() => {
    const g = this.g(), c = this.c(), v = this.f();
    if (!g || !c || !v.member) return null;
    const n = this.figures();
    if (n.discount === null) return { error: 'Enter the winning bid to see the figures.' };
    return chitCalc(g.chit_value, dividendMembers(g, c, v.member).length, n.discount, g.rules, n.dividend, n.payout);
  });

  constructor() {
    super();
    void inject(FinanceFilesService).load().catch(() => undefined);
    effect(() => {
      const c = this.c(), r = this.saved();
      const key = c ? `${c.id}|${r?.id}|${r?.version}|${r?.status}` : '';
      if (!c || key === this.from) return;
      this.from = key;
      untracked(() => {
        const rs = (p: number) => String(p / 100);
        this.changed.set(false);
        this.f.set(r ? { member: r.member_id, date: r.result_date, method: r.method, discount: rs(r.discount), dividend: rs(r.dividend_each), payout: rs(r.net_payout), remarks: r.remarks, reason: '' }
          : { member: c.member_id ?? '', date: c.auction_date <= this.today ? c.auction_date : '', method: this.methods()[0], discount: '', dividend: '', payout: '', remarks: '', reason: '' });
        if (r) this.pay.set({ status: r.payout_status, date: r.payout_date ?? '', method: r.payout_method, ref: r.payout_reference });
      });
    });
  }

  name(id: string): string { return this.g()?.members.find((m) => m.id === id)?.full_name ?? ''; }
  put(k: keyof ReturnType<typeof this.f>, ev: Event): void {
    this.changed.set(true);
    this.f.update((v) => ({ ...v, [k]: this.val(ev) }));
  }
  putPay(p: Partial<ReturnType<typeof this.pay>>): void { this.pay.update((v) => ({ ...v, ...p })); }

  async save(): Promise<void> {
    const v = this.f(), k = this.calc();
    if (!v.member) return this.error.set('Choose the member who lifted.');
    if (!v.date) return this.error.set('Enter the result date.');
    if (!k || 'error' in k) return this.error.set(k ? k.error : 'Check the figures.');
    if (this.fixing() && v.reason.trim().length < 5) return this.error.set('Give a reason for the correction.');
    const n = this.figures();
    if (await this.act(() => this.svc.saveResult({ cycle_id: this.cid(), member_id: v.member, result_date: v.date, method: v.method, discount: n.discount, dividend_each: n.dividend, net_payout: n.payout, remarks: v.remarks, reason: v.reason }), this.fixing() ? 'Result corrected' : 'Draft saved')) {
      this.fixing.set(false);
      this.changed.set(false);
    }
  }
  publish(id: string): Promise<unknown> { return this.act(() => this.svc.publish(id), 'Result published'); }
  async savePay(): Promise<void> {
    const p = this.pay();
    if (p.status === 'paid' && (!p.date || !p.method)) return this.error.set('Enter how and when it was paid.');
    await this.act(() => this.svc.savePayout(this.saved()!.id, p.status, p.status === 'paid' ? p.date : null, p.status === 'paid' ? p.method : '', p.ref.trim()), 'Payout saved');
  }
}
