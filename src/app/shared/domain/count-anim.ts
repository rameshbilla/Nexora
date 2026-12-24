/**
 * Rupee amounts inside a piece of text ("Payable ₹17,017", "−₹1,250.50") and the text for one
 * frame of a count-up animation. Pure: the DOM side is CountAnimatorService.
 */

export interface AmountToken {
  start: number;
  end: number;
  /** Paise. */
  value: number;
  decimals: boolean;
}

// ₹ followed by Indian-grouped digits and optional paise. Not "₹ • • •" (hidden amounts).
const AMOUNT = /₹\s?(\d{1,3}(?:,\d{2})*(?:,\d{3})|\d+)(\.\d{1,2})?(?![\d,])/g;

export function amountTokens(text: string): AmountToken[] {
  const out: AmountToken[] = [];
  if (!text || !text.includes('₹')) return out;
  AMOUNT.lastIndex = 0;
  for (let m = AMOUNT.exec(text); m; m = AMOUNT.exec(text)) {
    const rupees = Number(m[1].replace(/,/g, ''));
    const paise = m[2] ? Math.round(Number(`0${m[2]}`) * 100) : 0;
    if (!Number.isFinite(rupees)) continue;
    out.push({ start: m.index, end: m.index + m[0].length, value: rupees * 100 + paise, decimals: !!m[2] });
  }
  return out;
}

const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function rupeeText(paise: number, decimals: boolean): string {
  return `₹${decimals ? exact.format(paise / 100) : whole.format(Math.round(paise / 100))}`;
}

/** Ease-out cubic. */
export function ease(p: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);
}

/**
 * `text` with every amount at `progress` (0..1) of the way from `from` (same order; missing = 0)
 * to its value. Whole rupees while counting; the exact text at the end.
 */
export function frameText(text: string, tokens: readonly AmountToken[], progress: number, from: readonly number[] = []): string {
  if (progress >= 1) return text;
  const e = ease(progress);
  let out = '';
  let at = 0;
  tokens.forEach((t, i) => {
    const start = from[i] ?? 0;
    const v = Math.round(start + (t.value - start) * e);
    out += text.slice(at, t.start) + rupeeText(v, false);
    at = t.end;
  });
  return out + text.slice(at);
}

/** Worth animating: has an amount, and is short enough to be a figure rather than a paragraph. */
export function shouldCount(text: string): boolean {
  return text.length <= 80 && amountTokens(text).some((t) => t.value > 0);
}
