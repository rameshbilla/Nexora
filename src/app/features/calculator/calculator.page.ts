import { ChangeDetectionStrategy, Component, computed, effect, HostListener, inject, input, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { emiCalc, evaluate, fdCalc, formatNumber, GrowthResult, GST_RATES, gstCalc, lumpsumCalc, rdCalc, sipCalc, typeKey } from '../../shared/domain/calculator';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { DonutChartComponent } from '../../shared/ui/donut-chart.component';

type Tab = 'basic' | 'emi' | 'sip' | 'deposit' | 'gst';

const HISTORY_KEY = 'nx.calc.history';
const KEYS = [
  ['AC', '⌫', '%', '÷'],
  ['7', '8', '9', '×'],
  ['4', '5', '6', '−'],
  ['1', '2', '3', '+'],
  ['( )', '0', '.', '='],
] as const;
const OPS = '+−×÷';
const C_MAIN = '#5B3FE4';
const C_GAIN = '#F59E0B';

const num = (s: string): number => parseFloat(s.replace(/,/g, '')) || 0;

/** Calculator: a keypad calculator with history, and EMI, SIP, FD / RD and GST calculators. Everything stays on the phone. */
@Component({
  selector: 'nx-calculator',
  imports: [IonContent, IonIcon, BackHeaderComponent, DonutChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Calculator" fallback="/tabs/home" />
      <main class="nx-page">
        <div class="nx-segment" role="tablist" aria-label="Calculators">
          @for (t of tabs; track t.key) {
            <button type="button" role="tab" [class.active]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="tab.set(t.key)">{{ t.label }}</button>
          }
        </div>

        @switch (tab()) {
          @case ('basic') {
            <section class="screen" aria-label="Calculator display" data-no-count>
              <div class="expr" role="img" [class.dim]="!expr()" [attr.aria-label]="expr() || '0'" (click)="placeCursor($event)">@if (expr()) {@for (c of chars(); track $index) {@if (at() === $index) {<i class="cur"></i>}<span>{{ c }}</span>}@if (at() === chars().length) {<i class="cur"></i>}} @else {0}</div>
              <div class="res" aria-live="polite">
                @if (preview(); as p) { <span>= {{ p }}</span> }
                @if (expr() && preview()) {
                  <button type="button" class="copy" (click)="copy()" aria-label="Copy result"><ion-icon name="copy-outline"></ion-icon></button>
                }
              </div>
            </section>
            <div class="pad" role="group" aria-label="Keypad">
              @for (row of keys; track $index) {
                @for (k of row; track k) {
                  <button type="button" class="key" [class.op]="isOp(k)" [class.eq]="k === '='" [class.fn]="k === 'AC' || k === '⌫' || k === '%'"
                    [attr.aria-label]="keyLabel(k)" (click)="press(k)">
                    @if (k === '⌫') { <ion-icon name="backspace-outline"></ion-icon> } @else { {{ k }} }
                  </button>
                }
              }
            </div>
            @if (history().length) {
              <div class="nx-section-head"><h2>History</h2><button type="button" class="link" (click)="clearHistory()">Clear</button></div>
              <div class="nx-list hist" data-no-count>
                @for (h of history(); track $index) {
                  <button type="button" class="nx-row" (click)="setExpr(h.result)">
                    <span class="body"><span class="sub">{{ h.expr }}</span><span class="title">= {{ show(h.result) }}</span></span>
                  </button>
                }
              </div>
            }
          }

          @case ('emi') {
            <section class="nx-card form" aria-label="Loan details">
              <div class="field"><label for="c-amt">Loan amount</label>
                <div class="inp"><span>₹</span><input id="c-amt" inputmode="decimal" [value]="emiAmt()" (input)="emiAmt.set($any($event.target).value)" /></div>
                <input type="range" min="10000" max="10000000" step="10000" [value]="num(emiAmt())" (input)="emiAmt.set($any($event.target).value)" aria-label="Loan amount slider" /></div>
              <div class="field"><label for="c-rate">Interest rate (% a year)</label>
                <div class="inp"><input id="c-rate" inputmode="decimal" [value]="emiRate()" (input)="emiRate.set($any($event.target).value)" /><span>%</span></div>
                <input type="range" min="0" max="30" step="0.1" [value]="num(emiRate())" (input)="emiRate.set($any($event.target).value)" aria-label="Rate slider" /></div>
              <div class="field"><label for="c-ten">Tenure</label>
                <div class="inp"><input id="c-ten" inputmode="numeric" [value]="emiTenure()" (input)="emiTenure.set($any($event.target).value)" />
                  <span class="unit">
                    <button type="button" [class.on]="emiYears()" (click)="emiYears.set(true)">Years</button>
                    <button type="button" [class.on]="!emiYears()" (click)="emiYears.set(false)">Months</button>
                  </span></div>
                <input type="range" min="1" [max]="emiYears() ? 30 : 360" step="1" [value]="num(emiTenure())" (input)="emiTenure.set($any($event.target).value)" aria-label="Tenure slider" /></div>
            </section>
            @if (emi(); as e) {
              <section class="rn-hero result">
                <div class="k">MONTHLY EMI</div>
                <div class="v">{{ inr(e.emi) }}</div>
                <div class="row"><span>Principal<b>{{ inr(num(emiAmt())) }}</b></span><span>Interest<b>{{ inr(e.interest) }}</b></span><span>Total<b>{{ inr(e.total) }}</b></span></div>
              </section>
              <section class="nx-card split">
                <nx-donut [slices]="emiSlices()"><b>{{ pctOf(e.interest, e.total) }}%</b><small>interest</small></nx-donut>
                <ul class="legend"><li><i [style.background]="main"></i>Principal</li><li><i [style.background]="gain"></i>Interest</li></ul>
              </section>
              <button type="button" class="nx-btn outline" (click)="showSchedule.set(!showSchedule())">{{ showSchedule() ? 'Hide' : 'Show' }} year-by-year schedule</button>
              @if (showSchedule()) {
                <section class="nx-card table" aria-label="Repayment schedule">
                  <div class="tr th"><span>Year</span><span>Principal</span><span>Interest</span><span>Balance</span></div>
                  @for (y of e.schedule; track y.year) {
                    <div class="tr"><span>{{ y.year }}</span><span>{{ inr(y.principal) }}</span><span>{{ inr(y.interest) }}</span><span>{{ inr(y.balance) }}</span></div>
                  }
                </section>
              }
            } @else { <p class="nx-muted hint">Enter the loan amount, rate and tenure.</p> }
          }

          @case ('sip') {
            <div class="rn-chips">
              <button type="button" [class.on]="sipMode() === 'sip'" (click)="sipMode.set('sip')">Monthly SIP</button>
              <button type="button" [class.on]="sipMode() === 'lump'" (click)="sipMode.set('lump')">Lump sum</button>
            </div>
            <section class="nx-card form" aria-label="Investment details">
              <div class="field"><label for="c-sip">{{ sipMode() === 'sip' ? 'Monthly investment' : 'One-time investment' }}</label>
                <div class="inp"><span>₹</span><input id="c-sip" inputmode="decimal" [value]="sipAmt()" (input)="sipAmt.set($any($event.target).value)" /></div>
                <input type="range" [min]="sipMode() === 'sip' ? 500 : 5000" [max]="sipMode() === 'sip' ? 200000 : 5000000" [step]="sipMode() === 'sip' ? 500 : 5000" [value]="num(sipAmt())" (input)="sipAmt.set($any($event.target).value)" aria-label="Amount slider" /></div>
              <div class="field"><label for="c-sr">Expected return (% a year)</label>
                <div class="inp"><input id="c-sr" inputmode="decimal" [value]="sipRate()" (input)="sipRate.set($any($event.target).value)" /><span>%</span></div>
                <input type="range" min="1" max="30" step="0.5" [value]="num(sipRate())" (input)="sipRate.set($any($event.target).value)" aria-label="Return slider" /></div>
              <div class="field"><label for="c-sy">Time (years)</label>
                <div class="inp"><input id="c-sy" inputmode="numeric" [value]="sipYears()" (input)="sipYears.set($any($event.target).value)" /><span>yrs</span></div>
                <input type="range" min="1" max="40" step="1" [value]="num(sipYears())" (input)="sipYears.set($any($event.target).value)" aria-label="Years slider" /></div>
            </section>
          }

          @case ('deposit') {
            <div class="rn-chips">
              <button type="button" [class.on]="depMode() === 'fd'" (click)="depMode.set('fd')">Fixed deposit</button>
              <button type="button" [class.on]="depMode() === 'rd'" (click)="depMode.set('rd')">Recurring deposit</button>
            </div>
            <section class="nx-card form" aria-label="Deposit details">
              <div class="field"><label for="c-da">{{ depMode() === 'fd' ? 'Deposit amount' : 'Monthly deposit' }}</label>
                <div class="inp"><span>₹</span><input id="c-da" inputmode="decimal" [value]="depAmt()" (input)="depAmt.set($any($event.target).value)" /></div></div>
              <div class="field"><label for="c-dr">Interest rate (% a year)</label>
                <div class="inp"><input id="c-dr" inputmode="decimal" [value]="depRate()" (input)="depRate.set($any($event.target).value)" /><span>%</span></div>
                <input type="range" min="1" max="12" step="0.05" [value]="num(depRate())" (input)="depRate.set($any($event.target).value)" aria-label="Rate slider" /></div>
              <div class="field"><label for="c-dm">Tenure (months)</label>
                <div class="inp"><input id="c-dm" inputmode="numeric" [value]="depMonths()" (input)="depMonths.set($any($event.target).value)" /><span>mo</span></div>
                <input type="range" min="1" max="120" step="1" [value]="num(depMonths())" (input)="depMonths.set($any($event.target).value)" aria-label="Months slider" /></div>
            </section>
          }

          @case ('gst') {
            <div class="rn-chips">
              <button type="button" [class.on]="gstMode() === 'add'" (click)="gstMode.set('add')">Add GST</button>
              <button type="button" [class.on]="gstMode() === 'remove'" (click)="gstMode.set('remove')">Remove GST</button>
            </div>
            <section class="nx-card form" aria-label="GST details">
              <div class="field"><label for="c-ga">{{ gstMode() === 'add' ? 'Amount before GST' : 'Amount including GST' }}</label>
                <div class="inp"><span>₹</span><input id="c-ga" inputmode="decimal" [value]="gstAmt()" (input)="gstAmt.set($any($event.target).value)" /></div></div>
              <div class="field"><span class="lbl">GST rate</span>
                <div class="rn-chips wrap" role="radiogroup" aria-label="GST rate">
                  @for (r of gstRates; track r) {
                    <button type="button" role="radio" [class.on]="gstRate() === r" [attr.aria-checked]="gstRate() === r" (click)="gstRate.set(r)">{{ r }}%</button>
                  }
                </div></div>
            </section>
            @if (gst(); as g) {
              <section class="rn-hero result">
                <div class="k">{{ gstMode() === 'add' ? 'TOTAL WITH GST' : 'AMOUNT BEFORE GST' }}</div>
                <div class="v">{{ inr(gstMode() === 'add' ? g.total : g.base) }}</div>
                <div class="row"><span>Base<b>{{ inr(g.base) }}</b></span><span>GST {{ gstRate() }}%<b>{{ inr(g.gst) }}</b></span><span>Total<b>{{ inr(g.total) }}</b></span></div>
              </section>
              <section class="nx-card">
                <dl class="nx-kv">
                  <dt>CGST ({{ gstRate() / 2 }}%)</dt><dd>{{ inr(g.half) }}</dd>
                  <dt>SGST ({{ gstRate() / 2 }}%)</dt><dd>{{ inr(g.half) }}</dd>
                  <dt>or IGST ({{ gstRate() }}%)</dt><dd>{{ inr(g.gst) }}</dd>
                </dl>
              </section>
            }
          }
        }

        @if (growth(); as g) {
          <section class="rn-hero result">
            <div class="k">{{ g.title }}</div>
            <div class="v">{{ inr(g.r.value) }}</div>
            <div class="row"><span>Invested<b>{{ inr(g.r.invested) }}</b></span><span>Earned<b>{{ inr(g.r.gain) }}</b></span><span>Growth<b>{{ pctOf(g.r.gain, g.r.invested) }}%</b></span></div>
          </section>
          <section class="nx-card split">
            <nx-donut [slices]="g.slices"><b>{{ pctOf(g.r.gain, g.r.value) }}%</b><small>earned</small></nx-donut>
            <ul class="legend"><li><i [style.background]="main"></i>Invested</li><li><i [style.background]="gain"></i>Earned</li></ul>
          </section>
          <p class="nx-muted hint">{{ g.note }}</p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .screen { background: var(--nx-hero-gradient); color: #fff; border-radius: var(--nx-radius-hero); padding: 18px 18px 14px; box-shadow: var(--nx-shadow-hero); min-height: 118px; display: flex; flex-direction: column; justify-content: flex-end; gap: 6px; }
    .expr { font: 600 34px var(--nx-font-display); text-align: right; word-break: break-all; line-height: 1.15; letter-spacing: .01em; }
    .expr.dim { opacity: .6; }
    .expr { cursor: text; padding: 6px 0; }
    .cur { display: inline-block; width: 2px; height: 1em; margin: 0 -1px; vertical-align: -.12em; border-radius: 1px; background: #fff; animation: cur 1.1s steps(1) infinite; }
    @keyframes cur { 50% { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .cur { animation: none; } }
    .res { display: flex; justify-content: flex-end; align-items: center; gap: 10px; min-height: 26px; font: 500 19px var(--nx-font-display); opacity: .9; }
    .copy { background: rgba(255,255,255,.18); border: 0; color: #fff; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; }
    .pad { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .key { height: 62px; border: 0; border-radius: 20px; background: var(--nx-surface); color: var(--nx-ink); font: 600 24px var(--nx-font-display); box-shadow: var(--nx-shadow-card); cursor: pointer; display: grid; place-items: center; transition: transform .12s; }
    .key:active { transform: scale(.94); }
    .key.op { background: var(--nx-primary-soft); color: var(--nx-primary); font-size: 27px; }
    .key.fn { color: var(--nx-primary); font-size: 20px; }
    .key.eq { background: var(--nx-primary); color: var(--nx-primary-contrast); box-shadow: 0 8px 18px rgba(var(--nx-primary-rgb), .35); }
    .key ion-icon { font-size: 24px; }
    .link { background: none; border: 0; color: var(--nx-primary); font-weight: 600; cursor: pointer; }
    .hist .nx-row { padding: 10px 14px; }
    .hist .title { text-align: right; }
    .hist .sub { text-align: right; }
    .form { display: flex; flex-direction: column; gap: 18px; }
    .field { display: flex; flex-direction: column; gap: 8px; }
    .field label, .lbl { font-size: 13px; font-weight: 600; color: var(--nx-muted); }
    .inp { display: flex; align-items: center; gap: 6px; border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 0 12px; background: var(--nx-surface); }
    .inp span { color: var(--nx-muted); font-weight: 600; }
    .inp input { flex: 1; min-width: 0; border: 0; outline: none; background: none; padding: 12px 0; font: 600 17px var(--nx-font-display); color: var(--nx-ink); }
    .unit { display: flex; gap: 4px; }
    .unit button { border: 0; background: var(--nx-surface-2); color: var(--nx-muted); border-radius: 99px; padding: 5px 10px; font: 600 12px var(--nx-font-body); cursor: pointer; }
    .unit button.on { background: var(--nx-primary); color: var(--nx-primary-contrast); }
    input[type=range] { width: 100%; accent-color: var(--nx-primary); }
    .result .v { font-size: 32px; }
    .split { display: grid; grid-template-columns: 150px 1fr; gap: 16px; align-items: center; }
    .split nx-donut b { font: 700 20px var(--nx-font-display); }
    .split nx-donut small { color: var(--nx-muted); font-size: 11px; }
    .legend { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; font-size: 14px; }
    .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 4px; margin-right: 8px; vertical-align: -1px; }
    .table { padding: 6px 12px; font-size: 12.5px; }
    .tr { display: grid; grid-template-columns: 40px 1fr 1fr 1fr; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--nx-line); text-align: right; font-variant-numeric: tabular-nums; }
    .tr span:first-child { text-align: left; }
    .tr:last-child { border-bottom: 0; }
    .th { color: var(--nx-muted); font-weight: 600; }
    .hint { font-size: 12.5px; margin: 0; }
  `,
})
export class CalculatorPage {
  private readonly toast = inject(ToastService);
  /** ?tab=emi|sip|deposit|gst opens that calculator. */
  readonly tabParam = input<string>('', { alias: 'tab' });

  protected readonly tabs: ReadonlyArray<{ key: Tab; label: string }> = [
    { key: 'basic', label: 'Basic' }, { key: 'emi', label: 'EMI' }, { key: 'sip', label: 'SIP' },
    { key: 'deposit', label: 'FD / RD' }, { key: 'gst', label: 'GST' },
  ];
  protected readonly keys = KEYS;
  protected readonly gstRates = GST_RATES;
  protected readonly main = C_MAIN;
  protected readonly gain = C_GAIN;
  protected readonly num = num;
  protected readonly tab = signal<Tab>('basic');

  // Basic
  protected readonly expr = signal('');
  protected readonly chars = computed(() => [...this.expr()]);
  /** Cursor position in the expression; tap the display to move it. */
  protected readonly at = signal(0);
  protected readonly history = signal<{ expr: string; result: string }[]>(this.loadHistory());
  protected readonly preview = computed(() => {
    const e = this.expr();
    if (!e || !/[+−×÷%]/.test(e.replace(/^−/, ''))) return null;
    const v = evaluate(e);
    return v === null ? null : formatNumber(v);
  });

  // EMI
  protected readonly emiAmt = signal('1000000');
  protected readonly emiRate = signal('8.5');
  protected readonly emiTenure = signal('20');
  protected readonly emiYears = signal(true);
  protected readonly showSchedule = signal(false);
  protected readonly emi = computed(() => emiCalc(num(this.emiAmt()), num(this.emiRate()), Math.round(num(this.emiTenure()) * (this.emiYears() ? 12 : 1))));

  // SIP / lump sum
  protected readonly sipMode = signal<'sip' | 'lump'>('sip');
  protected readonly sipAmt = signal('5000');
  protected readonly sipRate = signal('12');
  protected readonly sipYears = signal('10');
  protected readonly sip = computed<GrowthResult | null>(() =>
    (this.sipMode() === 'sip' ? sipCalc : lumpsumCalc)(num(this.sipAmt()), num(this.sipRate()), num(this.sipYears())));

  // FD / RD
  protected readonly depMode = signal<'fd' | 'rd'>('fd');
  protected readonly depAmt = signal('100000');
  protected readonly depRate = signal('7');
  protected readonly depMonths = signal('12');
  protected readonly deposit = computed<GrowthResult | null>(() =>
    (this.depMode() === 'fd' ? fdCalc : rdCalc)(num(this.depAmt()), num(this.depRate()), Math.round(num(this.depMonths()))));

  // GST
  protected readonly gstMode = signal<'add' | 'remove'>('add');
  protected readonly gstAmt = signal('1000');
  protected readonly gstRate = signal<number>(18);
  protected readonly gst = computed(() => gstCalc(num(this.gstAmt()), this.gstRate(), this.gstMode()));

  protected readonly emiSlices = computed(() => { const e = this.emi(); return e ? this.donut(e.total - e.interest, e.interest, 'Principal', 'Interest') : []; });

  /** Result card for SIP / lump sum and FD / RD. */
  protected readonly growth = computed(() => {
    const t = this.tab();
    const r = t === 'sip' ? this.sip() : t === 'deposit' ? this.deposit() : null;
    if (!r) return null;
    return {
      r,
      title: t === 'sip' ? 'ESTIMATED VALUE' : 'MATURITY VALUE',
      note: t === 'sip' ? 'An estimate at a fixed yearly return; real market returns go up and down.' : 'Compounded quarterly, as most Indian banks do. Tax (TDS) is not deducted.',
      slices: this.donut(r.invested, r.gain, 'Invested', 'Earned'),
    };
  });

  constructor() {
    effect(() => {
      const t = this.tabParam();
      if (this.tabs.some(x => x.key === t)) this.tab.set(t as Tab);
    });
  }

  // ------------------------------------------------------------------ keypad

  protected isOp(k: string): boolean { return OPS.includes(k); }
  protected keyLabel(k: string): string {
    return ({ AC: 'Clear', '⌫': 'Delete', '÷': 'Divide', '×': 'Multiply', '−': 'Minus', '+': 'Plus', '=': 'Equals', '( )': 'Bracket', '%': 'Percent' } as Record<string, string>)[k] ?? k;
  }

  protected press(k: string): void {
    if (k === 'AC') return this.setExpr('');
    if (k === '=') return this.equals();
    const next = typeKey({ expr: this.expr(), at: this.at() }, k);
    this.setExpr(next.expr, next.at);
  }

  /** Shows an expression, with the cursor at the end unless a position is given. */
  protected setExpr(expr: string, at = expr.length): void {
    this.expr.set(expr);
    this.at.set(at);
  }

  /** Moves the cursor to the gap between characters nearest to the tap. */
  protected placeCursor(ev: MouseEvent): void {
    let best = Infinity;
    Array.from((ev.currentTarget as HTMLElement).querySelectorAll('span')).forEach((el, i) => {
      const r = el.getBoundingClientRect();
      // The tapped line first (long sums wrap), then the nearest side of a character.
      const row = Math.max(r.top - ev.clientY, ev.clientY - r.bottom, 0) * 1000;
      for (const [x, at] of [[r.left, i], [r.right, i + 1]]) {
        const d = row + Math.abs(ev.clientX - x);
        if (d < best) { best = d; this.at.set(at); }
      }
    });
  }

  private equals(): void {
    const e = this.expr();
    const v = evaluate(e);
    if (v === null) {
      if (e) void this.toast.show('That calculation is incomplete.', 'info');
      return;
    }
    const result = String(v);
    if (result !== e) {
      this.history.update(h => [{ expr: e, result }, ...h].slice(0, 20));
      localStorage.setItem(HISTORY_KEY, JSON.stringify(this.history()));
    }
    this.setExpr(result.replace('-', '−'));
  }

  protected show(result: string): string { return formatNumber(parseFloat(result)); }

  protected clearHistory(): void {
    this.history.set([]);
    localStorage.removeItem(HISTORY_KEY);
  }

  private loadHistory(): { expr: string; result: string }[] {
    try {
      const v = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
      return Array.isArray(v) ? v.slice(0, 20) : [];
    } catch {
      return [];
    }
  }

  protected async copy(): Promise<void> {
    const v = evaluate(this.expr());
    if (v === null) return;
    await navigator.clipboard?.writeText(String(v)).then(() => this.toast.show('Copied', 'success'), () => undefined);
  }

  /** Physical keyboard (tablets, Chromebooks, desktop). */
  @HostListener('document:keydown', ['$event'])
  protected onKey(ev: KeyboardEvent): void {
    if (this.tab() !== 'basic' || (ev.target as HTMLElement)?.tagName === 'INPUT') return;
    const end = this.expr().length;
    const move: Record<string, number> = { ArrowLeft: Math.max(0, this.at() - 1), ArrowRight: Math.min(end, this.at() + 1), Home: 0, End: end };
    if (end && ev.key in move && !(ev.target as HTMLElement)?.closest?.('[role="tablist"]')) {
      ev.preventDefault();
      this.at.set(move[ev.key]);
      return;
    }
    const map: Record<string, string> = { '*': '×', x: '×', '/': '÷', '-': '−', '+': '+', Enter: '=', '=': '=', Backspace: '⌫', Escape: 'AC', '%': '%', '.': '.', '(': '( )', ')': '( )' };
    const k = /^[0-9]$/.test(ev.key) ? ev.key : map[ev.key];
    if (!k) return;
    ev.preventDefault();
    this.press(k);
  }

  // ------------------------------------------------------------------ money

  protected inr(n: number): string { return '₹' + Math.round(n).toLocaleString('en-IN'); }
  protected pctOf(part: number, whole: number): number { return whole > 0 ? Math.round((part / whole) * 100) : 0; }
  private donut(a: number, b: number, an: string, bn: string) {
    const t = a + b || 1;
    return [
      { amount: a, color: C_MAIN, name: an, pct: Math.round((a / t) * 100) },
      { amount: b, color: C_GAIN, name: bn, pct: Math.round((b / t) * 100) },
    ];
  }
}
