/**
 * Exact money arithmetic for Trip Expenses. All amounts are integer minor units; any
 * division goes through `distribute`, which never loses or creates a single paisa.
 */

/** Minor-unit digits per ISO currency. Anything not listed uses 2. */
const DECIMALS: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, IDR: 0, CLP: 0, ISK: 0, HUF: 2, BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3 };

export function currencyDecimals(code: string): number {
  return DECIMALS[code.toUpperCase()] ?? 2;
}

export function assertMinor(n: number, what = 'amount'): void {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} must be a whole number of minor units`);
}

/**
 * Splits `total` minor units in proportion to non-negative integer `weights` using the
 * largest-remainder method. The result always sums exactly to `total`. Ties in remainders
 * go to the earlier index, so callers control tie-breaks through the order of `weights`.
 */
export function distribute(total: number, weights: readonly number[]): number[] {
  assertMinor(total, 'total');
  if (total < 0) return distribute(-total, weights).map((v) => -v);
  if (!weights.length) throw new RangeError('at least one weight is required');
  weights.forEach((w) => {
    if (!Number.isSafeInteger(w) || w < 0) throw new RangeError('weights must be non-negative whole numbers');
  });
  const W = weights.reduce((s, w) => s + BigInt(w), 0n);
  if (W === 0n) throw new RangeError('weights must not all be zero');
  const T = BigInt(total);
  const floors = weights.map((w) => (T * BigInt(w)) / W);
  const rems = weights.map((w, i) => ({ i, r: (T * BigInt(w)) % W }));
  let left = Number(T - floors.reduce((s, f) => s + f, 0n));
  rems.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  const out = floors.map(Number);
  for (const { i } of rems) {
    if (left <= 0) break;
    if (weights[i] === 0) continue;
    out[i] += 1;
    left--;
  }
  return out;
}

const RATE_SCALE = 10n ** 10n;

/** Parses a positive decimal rate string ("83.1245") into an integer scaled by 10^10. */
export function parseRate(rate: string | number): bigint {
  const s = String(rate).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new RangeError('exchange rate must be a positive decimal number');
  const [int, frac = ''] = s.split('.');
  if (frac.length > 10) throw new RangeError('exchange rate supports at most 10 decimal places');
  const v = BigInt(int) * RATE_SCALE + BigInt(frac.padEnd(10, '0'));
  if (v <= 0n) throw new RangeError('exchange rate must be greater than zero');
  return v;
}

/** Integer division rounded half-to-even (banker's rounding). Divisor must be positive. */
function divHalfEven(n: bigint, d: bigint): bigint {
  const neg = n < 0n;
  const a = neg ? -n : n;
  let q = a / d;
  const r = a % d;
  if (r * 2n > d || (r * 2n === d && q % 2n === 1n)) q += 1n;
  return neg ? -q : q;
}

/**
 * Converts `amount` minor units of `from` into minor units of `to` at `rate` (units of `to`
 * per 1 unit of `from`), rounding half-to-even. Same currency with rate 1 returns `amount`.
 */
export function convert(amount: number, rate: string | number, from: string, to: string): number {
  assertMinor(amount);
  if (from.toUpperCase() === to.toUpperCase()) {
    if (parseRate(rate) !== RATE_SCALE) throw new RangeError('rate must be 1 for the same currency');
    return amount;
  }
  const r = parseRate(rate);
  const scaleFrom = 10n ** BigInt(currencyDecimals(from));
  const scaleTo = 10n ** BigInt(currencyDecimals(to));
  return Number(divHalfEven(BigInt(amount) * r * scaleTo, scaleFrom * RATE_SCALE));
}

/**
 * Converts several parts of one amount so that the converted parts still sum exactly to the
 * converted whole (largest remainder against the converted total).
 */
export function convertParts(parts: readonly number[], rate: string | number, from: string, to: string): { total: number; parts: number[] } {
  const sum = parts.reduce((s, p) => s + p, 0);
  const total = convert(sum, rate, from, to);
  if (sum === 0) return { total, parts: parts.map(() => 0) };
  return { total, parts: distribute(total, parts.map((p) => Math.abs(p))) };
}

/** "1234.5" / "1,234.50" → minor units, or null when not a valid non-negative amount. */
export function parseAmount(input: string | number | null | undefined, currency = 'INR'): number | null {
  if (input === null || input === undefined) return null;
  const s = String(input).replace(/[,\s₹]/g, '').trim();
  const dec = currencyDecimals(currency);
  const re = dec === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${dec}})?$`);
  if (!s || !re.test(s)) return null;
  const [int, frac = ''] = s.split('.');
  const v = Number(int) * 10 ** dec + Number(frac.padEnd(dec, '0') || 0);
  return Number.isSafeInteger(v) ? v : null;
}

export function formatMoney(minor: number, currency = 'INR'): string {
  const dec = currencyDecimals(currency);
  const value = minor / 10 ** dec;
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: minor % 10 ** dec === 0 ? 0 : dec, maximumFractionDigits: dec }).format(value);
  } catch {
    return `${currency} ${value.toFixed(dec)}`;
  }
}
