/**
 * Calculator maths. Pure: a safe expression evaluator for the keypad (no eval) and the
 * money calculators (EMI, SIP, FD, RD, GST). Amounts here are plain rupees, not paise.
 */
import { rdMaturity } from './bank-interest';

// ------------------------------------------------------------------ keypad expressions

type Tok = { t: 'num'; v: number } | { t: 'op'; v: '+' | '-' | '*' | '/' } | { t: '%' } | { t: '(' } | { t: ')' };

function tokens(src: string): Tok[] | null {
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '').replace(/\s+/g, '');
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const text = s.slice(i, j);
      if ((text.match(/\./g) ?? []).length > 1 || text === '.') return null;
      out.push({ t: 'num', v: parseFloat(text) });
      i = j;
    } else if ('+-*/'.includes(c)) { out.push({ t: 'op', v: c as '+' | '-' | '*' | '/' }); i++; }
    else if (c === '%') { out.push({ t: '%' }); i++; }
    else if (c === '(') { out.push({ t: '(' }); i++; }
    else if (c === ')') { out.push({ t: ')' }); i++; }
    else return null;
  }
  return out;
}

/** Rounds away floating-point noise (0.1 + 0.2 → 0.3). */
export function tidy(n: number): number {
  if (!isFinite(n)) return n;
  return parseFloat(n.toPrecision(12));
}

/**
 * Evaluates a keypad expression: + − × ÷, brackets, decimals, unary minus and phone-style %:
 * "200 + 10%" = 220, "200 − 10%" = 180, "200 × 10%" = 20, "10%" = 0.1.
 * Returns null for an incomplete or invalid expression, and for division by zero.
 */
export function evaluate(src: string): number | null {
  const toks = tokens(src);
  if (!toks || !toks.length) return null;
  let i = 0;
  const peek = () => toks[i];

  // factor := ('-'|'+') factor | number | '(' expr ')'  — then any number of '%'
  const factor = (): { v: number; pct: boolean } => {
    const t = toks[i++];
    if (!t) throw 0;
    let v: number;
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) {
      const f = factor();
      return { v: t.v === '-' ? -f.v : f.v, pct: f.pct };
    } else if (t.t === 'num') v = t.v;
    else if (t.t === '(') {
      v = expr();
      if (toks[i++]?.t !== ')') throw 0;
    } else throw 0;
    let pct = false;
    while (peek()?.t === '%') { i++; v = v / 100; pct = true; }
    return { v, pct };
  };

  const term = (): { v: number; pct: boolean } => {
    let f = factor();
    let single = true;
    for (;;) {
      const t = peek();
      if (t?.t !== 'op' || (t.v !== '*' && t.v !== '/')) break;
      i++;
      const r = factor();
      single = false;
      if (t.v === '/' && r.v === 0) throw 0;
      f = { v: t.v === '*' ? f.v * r.v : f.v / r.v, pct: false };
    }
    return { v: f.v, pct: single && f.pct };
  };

  const expr = (): number => {
    let left = term().v;
    for (;;) {
      const t = peek();
      if (t?.t !== 'op' || (t.v !== '+' && t.v !== '-')) break;
      i++;
      const r = term();
      const amt = r.pct ? left * r.v : r.v;
      left = t.v === '+' ? left + amt : left - amt;
    }
    return left;
  };

  try {
    const v = expr();
    if (i !== toks.length || !isFinite(v)) return null;
    return tidy(v);
  } catch {
    return null;
  }
}

/** The typed expression and where the cursor is in it (0 = before the first character). */
export interface KeypadState { expr: string; at: number }

const isOperator = (c: string): boolean => c !== '' && '+−×÷'.includes(c);
const openBrackets = (s: string): number => (s.match(/\(/g) ?? []).length - (s.match(/\)/g) ?? []).length;

/** Types one keypad key (a digit, an operator, ".", "%", "( )" or "⌫") at the cursor. Keys that make no sense there do nothing. */
export function typeKey(state: KeypadState, k: string): KeypadState {
  const before = state.expr.slice(0, state.at);
  const after = state.expr.slice(state.at);
  const last = before.slice(-1);
  const next = after.slice(0, 1);
  const put = (left: string, right = after): KeypadState => ({ expr: left + right, at: left.length });

  if (k === '⌫') return put(before.slice(0, -1));
  if (k === '( )') {
    const operand = /[0-9.)%]/.test(last);
    if (operand && openBrackets(before) > 0 && openBrackets(state.expr) > 0) return put(before + ')', (/[0-9.(]/.test(next) ? '×' : '') + after);
    return put(before + (operand ? '×(' : '('));
  }
  if (k === '.') {
    const left = /[0-9.]*$/.exec(before)![0];
    const right = /^[0-9.]*/.exec(after)![0];
    if ((left + right).includes('.')) return state;
    return put(before + (left === '' ? '0.' : '.'));
  }
  if (k === '%') return /[0-9)]/.test(last) && !/[0-9.]/.test(next) ? put(before + '%') : state;
  if (isOperator(k)) {
    if ((!before || last === '(') && (k !== '−' || next === '−')) return state;
    if (isOperator(last)) {
      // Replace the operator before the cursor (but allow "×−" for a negative number).
      if (k === '−' && (last === '×' || last === '÷')) return next === '−' ? state : put(before + k);
      const kept = before.replace(/[+−×÷]+$/, '');
      return kept && !kept.endsWith('(') ? put(kept + k) : state;
    }
    // Just before an operator: change that one instead of adding a second.
    return put(before + k, before && last !== '(' && isOperator(next) ? after.slice(1) : after);
  }
  // Digits; a digit right after ")" or "%", or right before "(", multiplies.
  if (state.expr.length > 60) return state;
  return put(before + (last === ')' || last === '%' ? '×' : '') + k, (next === '(' ? '×' : '') + after);
}

/** Indian digit grouping for calculator output (12,34,567.89), up to `maxDecimals` places. */
export function formatNumber(n: number, maxDecimals = 8): string {
  if (!isFinite(n)) return 'Error';
  if (Math.abs(n) >= 1e15 || (n !== 0 && Math.abs(n) < 1e-8)) return n.toExponential(6).replace(/\.?0+e/, 'e');
  return n.toLocaleString('en-IN', { maximumFractionDigits: maxDecimals });
}

// ------------------------------------------------------------------ money calculators

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface EmiResult { emi: number; interest: number; total: number; schedule: { year: number; principal: number; interest: number; balance: number }[] }

/** Reducing-balance EMI. Rate is yearly %, tenure in months. 0% = principal / months. */
export function emiCalc(principal: number, ratePct: number, months: number): EmiResult | null {
  if (!(principal > 0) || !(months >= 1) || !(ratePct >= 0)) return null;
  const r = ratePct / 12 / 100;
  const emi = r === 0 ? principal / months : (principal * r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1);
  const schedule: EmiResult['schedule'] = [];
  let bal = principal;
  let yp = 0, yi = 0;
  for (let m = 1; m <= months; m++) {
    const int = bal * r;
    const pr = Math.min(bal, emi - int);
    bal -= pr;
    yp += pr; yi += int;
    if (m % 12 === 0 || m === months) {
      schedule.push({ year: Math.ceil(m / 12), principal: r2(yp), interest: r2(yi), balance: r2(Math.max(0, bal)) });
      yp = 0; yi = 0;
    }
  }
  const total = emi * months;
  return { emi: r2(emi), interest: r2(total - principal), total: r2(total), schedule };
}

export interface GrowthResult { invested: number; gain: number; value: number }

/** SIP: a fixed amount at the start of every month, compounded monthly at the expected yearly return. */
export function sipCalc(monthly: number, ratePct: number, years: number): GrowthResult | null {
  if (!(monthly > 0) || !(years > 0) || !(ratePct >= 0)) return null;
  const n = Math.round(years * 12);
  const i = ratePct / 12 / 100;
  const value = i === 0 ? monthly * n : monthly * ((Math.pow(1 + i, n) - 1) / i) * (1 + i);
  const invested = monthly * n;
  return { invested: r2(invested), gain: r2(value - invested), value: r2(value) };
}

/** Lump sum growing at a yearly return, compounded yearly. */
export function lumpsumCalc(amount: number, ratePct: number, years: number): GrowthResult | null {
  if (!(amount > 0) || !(years > 0) || !(ratePct >= 0)) return null;
  const value = amount * Math.pow(1 + ratePct / 100, years);
  return { invested: r2(amount), gain: r2(value - amount), value: r2(value) };
}

/** Fixed deposit compounded `perYear` times a year (Indian banks: quarterly = 4). */
export function fdCalc(principal: number, ratePct: number, months: number, perYear = 4): GrowthResult | null {
  if (!(principal > 0) || !(months >= 1) || !(ratePct >= 0)) return null;
  const value = principal * Math.pow(1 + ratePct / 100 / perYear, (perYear * months) / 12);
  return { invested: r2(principal), gain: r2(value - principal), value: r2(value) };
}

/** Recurring deposit: each monthly deposit compounds quarterly until maturity (as banks quote). */
export function rdCalc(monthly: number, ratePct: number, months: number): GrowthResult | null {
  if (!(monthly > 0) || !(months >= 1) || !(ratePct >= 0)) return null;
  const value = rdMaturity(Math.round(monthly * 100), Math.round(ratePct * 100), months) / 100;
  const invested = monthly * months;
  return { invested: r2(invested), gain: r2(value - invested), value: r2(value) };
}

export interface GstResult { base: number; gst: number; total: number; half: number }

/**
 * GST on an amount. 'add': the amount is before tax. 'remove': the amount already includes tax.
 * `half` is the CGST (= SGST) share within one state.
 */
export function gstCalc(amount: number, ratePct: number, mode: 'add' | 'remove'): GstResult | null {
  if (!(amount > 0) || !(ratePct >= 0)) return null;
  const base = mode === 'add' ? amount : amount / (1 + ratePct / 100);
  const gst = base * (ratePct / 100);
  return { base: r2(base), gst: r2(gst), total: r2(base + gst), half: r2(gst / 2) };
}

export const GST_RATES = [0, 3, 5, 12, 18, 28] as const;
