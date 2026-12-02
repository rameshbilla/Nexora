/**
 * "Money care": three checks on the user's own SMS / email, on the phone. Pure.
 *
 *  1. Bank fees: SMS charges, ATM fees, minimum-balance penalties, card late fees, interest,
 *     annual fees, forex markup, bounce charges, GST on charges. Totals per year with tips.
 *  2. Refunds: "refund of Rs X initiated" is tracked until the matching credit arrives;
 *     late ones are flagged, with a ready complaint message.
 *  3. AutoPay / mandates: UPI AutoPay, e-NACH and card standing instructions that can take
 *     money automatically, with their status, last debit and next (pre-debit notice) date.
 */
import { IsoDate, Message, Paise, Transaction } from '../models/domain';
import { parseRupees } from './money';
import { detectBank } from './txn-label';

const MONEY = String.raw`(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)`;
const MONEY_RE = new RegExp(MONEY, 'i');
const DAY = 86_400_000;

function amountIn(text: string): Paise | null {
  const m = MONEY_RE.exec(text);
  return m ? parseRupees(m[1]) : null;
}

function textOf(m: Pick<Message, 'subject' | 'snippet'>): string {
  return `${m.subject ?? ''}\n${m.snippet ?? ''}`;
}

function tidy(name: string): string {
  const n = name.replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.,;:-]+$/, '');
  return n.length <= 4 ? n.toUpperCase() : n.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

// =============================================================== 1. bank fees

export type FeeKind = 'sms' | 'atm' | 'min_balance' | 'late_fee' | 'interest' | 'annual' | 'forex' | 'bounce' | 'transfer' | 'convenience' | 'gst' | 'other';

export const FEE_INFO: Record<FeeKind, { label: string; tip: string }> = {
  sms: { label: 'SMS alert charges', tip: 'Usually ₹15–25 a quarter. Some banks waive it if you keep a higher balance or switch to app / email alerts.' },
  atm: { label: 'ATM charges', tip: 'Only 3–5 free ATM uses a month. Use your own bank’s ATM, withdraw less often, or pay by UPI.' },
  min_balance: { label: 'Minimum balance penalty', tip: 'Keep the average monthly balance, or ask the bank to convert to a zero-balance (BSBD) account.' },
  late_fee: { label: 'Late payment fees', tip: 'Pay at least the minimum due before the due date. Turn on AutoPay for the minimum, or use Nexora’s card bill reminders.' },
  interest: { label: 'Interest / finance charges', tip: 'Card interest is 36–45% a year. Pay the full card bill, not just the minimum, or convert big dues to a cheaper EMI.' },
  annual: { label: 'Annual / renewal fees', tip: 'Ask the bank to waive it, or spend the waiver amount on the card. Close cards you no longer use.' },
  forex: { label: 'Foreign currency markup', tip: 'Most cards add 2–3.5% on foreign spends. Use a zero-forex card for travel and international sites.' },
  bounce: { label: 'Bounce / return charges', tip: 'Keep enough balance before EMI, SIP and cheque dates. Each bounce also hurts your credit score.' },
  transfer: { label: 'Transfer charges (IMPS / NEFT)', tip: 'UPI and NEFT through the app are usually free. Avoid branch transfers.' },
  convenience: { label: 'Convenience / processing fees', tip: 'Pay bills on the biller’s site or by UPI to avoid card convenience fees. Fuel surcharge is waived on many fuel cards.' },
  gst: { label: 'GST on bank charges', tip: '18% GST is added to every charge: avoiding the charge removes it too.' },
  other: { label: 'Other bank charges', tip: 'Ask your bank what the charge is for; many one-off charges are reversed if you request it.' },
};

const FEE_RULES: Array<[FeeKind, RegExp]> = [
  ['gst', /\bgst\b.{0,30}\b(?:on\s+)?(?:charges?|fees?)\b|\b(?:igst|cgst|sgst)\b/i],
  ['sms', /\bsms\s*(?:alert)?\s*(?:charges?|fees?)\b/i],
  ['atm', /\batm\b.{0,40}\b(?:charges?|fees?)\b|\b(?:charges?|fees?)\b.{0,30}\batm\b|\bcash\s+withdrawal\s+(?:charges?|fees?)\b/i],
  ['min_balance', /\b(?:non[-\s]?maint(?:enance|ainance)?|min(?:imum)?\.?\s*(?:avg\.?|average|monthly)?\s*bal(?:ance)?|\bamb\b|\bmab\b|\bqab\b)\b.{0,40}\b(?:charges?|fees?|penalty)\b|\b(?:charges?|penalty)\b.{0,30}\bmin(?:imum)?\.?\s*bal/i],
  ['late_fee', /\blate\s*(?:payment)?\s*(?:fees?|charges?)\b|\boverdue\s+(?:fees?|charges?)\b/i],
  ['interest', /\b(?:finance|interest)\s+charges?\b|\binterest\s+(?:of\s+)?(?:rs\.?|inr|₹)?\s*[\d,.]+\s*(?:has\s+been\s+)?(?:charged|debited)\b/i],
  ['annual', /\b(?:annual|renewal|joining|membership|maintenance|amc)\s+(?:fees?|charges?)\b|\bdebit\s+card\s+(?:fees?|charges?)\b/i],
  ['forex', /\b(?:forex|foreign\s+currency|cross[-\s]?currency|dcc|markup)\s+(?:fees?|charges?|mark[-\s]?up)\b|\bmark[-\s]?up\s+fee\b/i],
  ['bounce', /\b(?:bounce|bounced|return(?:ed)?|dishonou?r(?:ed)?|insufficient\s+funds?)\b.{0,40}\b(?:charges?|fees?|penalty)\b|\b(?:ecs|nach|emi|cheque|si)\s+return\s+charges?\b/i],
  ['transfer', /\b(?:imps|neft|rtgs|fund\s+transfer)\s+(?:charges?|fees?)\b/i],
  ['convenience', /\b(?:convenience|processing|surcharge|fuel\s+surcharge|service)\s+(?:fees?|charges?)\b|\bfuel\s+surcharge\b/i],
];

/** Generic "charges debited" when no specific rule matched. */
const GENERIC_FEE = /\b(?:charges?|fees?|penalty)\b.{0,40}\b(?:debited|deducted|levied|charged|recovered|applied)\b|\b(?:debited|deducted|levied|recovered)\b.{0,40}\b(?:towards|for|as)\s+.{0,25}\b(?:charges?|fees?|penalty)\b/i;
/** Not a fee that was taken: offers, waivers, reversals, "no charges", fee schedules. */
const NOT_A_FEE = /\b(?:waived?|reversed|reversal|refund(?:ed)?|cashback|no\s+(?:extra\s+)?(?:charges?|fees?)|zero\s+(?:charges?|fees?)|free\s+of\s+charge|will\s+be\s+(?:charged|levied|debited)|to\s+avoid|avoid\s+(?:charges?|fees?|late)|is\s+due|due\s+(?:date|on|by))\b/i;

export interface FeeItem {
  key: string;
  kind: FeeKind;
  amount: Paise;
  at: string;
  bank: string | null;
  text: string;
  messageId: string | null;
  transactionId: string | null;
}

export function classifyFee(text: string): FeeKind | null {
  if (!text || NOT_A_FEE.test(text)) return null;
  for (const [kind, re] of FEE_RULES) if (re.test(text)) return kind;
  return GENERIC_FEE.test(text) ? 'other' : null;
}

/** Fees found in transactions (with their SMS) and in messages that were not turned into transactions. */
export function findFees(txns: readonly Transaction[], messages: readonly Message[]): FeeItem[] {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const out: FeeItem[] = [];
  for (const t of txns) {
    if (t.deleted_at || t.status === 'rejected' || t.direction !== 'debit') continue;
    const m = t.source_message_id ? byId.get(t.source_message_id) : undefined;
    const text = m ? textOf(m) : `${t.counterparty ?? ''} ${t.description ?? ''}`;
    const kind = classifyFee(text);
    if (!kind) continue;
    if (m) seen.add(m.id);
    out.push({ key: `t:${t.id}`, kind, amount: t.amount, at: t.txn_at, bank: detectBank(m?.sender, text)?.name ?? null, text: (m?.snippet ?? text).slice(0, 220), messageId: m?.id ?? null, transactionId: t.id });
  }
  for (const m of messages) {
    if (m.deleted_at || seen.has(m.id) || m.category === 'otp') continue;
    const text = textOf(m);
    const kind = classifyFee(text);
    const amount = kind ? amountIn(text) : null;
    if (!kind || !amount) continue;
    out.push({ key: `m:${m.id}`, kind, amount, at: m.received_at, bank: detectBank(m.sender, text)?.name ?? null, text: m.snippet.slice(0, 220), messageId: m.id, transactionId: null });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export interface FeeSummary {
  total: Paise;
  count: number;
  byKind: Array<{ kind: FeeKind; label: string; tip: string; amount: Paise; count: number }>;
  byBank: Array<{ bank: string; amount: Paise }>;
}

export function summariseFees(items: readonly FeeItem[], from: Date, to: Date = new Date()): FeeSummary {
  const list = items.filter((i) => {
    const t = new Date(i.at).getTime();
    return t >= from.getTime() && t <= to.getTime();
  });
  const kinds = new Map<FeeKind, { amount: Paise; count: number }>();
  const banks = new Map<string, Paise>();
  for (const i of list) {
    const k = kinds.get(i.kind) ?? { amount: 0, count: 0 };
    k.amount += i.amount;
    k.count++;
    kinds.set(i.kind, k);
    const b = i.bank ?? 'Other';
    banks.set(b, (banks.get(b) ?? 0) + i.amount);
  }
  return {
    total: list.reduce((s, i) => s + i.amount, 0),
    count: list.length,
    byKind: [...kinds.entries()].map(([kind, v]) => ({ kind, label: FEE_INFO[kind].label, tip: FEE_INFO[kind].tip, ...v })).sort((a, b) => b.amount - a.amount),
    byBank: [...banks.entries()].map(([bank, amount]) => ({ bank, amount })).sort((a, b) => b.amount - a.amount),
  };
}

// =============================================================== 2. refunds

export type RefundState = 'received' | 'waiting' | 'overdue';

export interface RefundCase {
  key: string;
  merchant: string;
  amount: Paise;
  initiatedAt: string;
  /** Latest date the merchant / bank promised. */
  expectedBy: IsoDate;
  reference: string | null;
  state: RefundState;
  /** The credit that settled it. */
  creditId: string | null;
  creditAt: string | null;
  messageId: string;
  text: string;
}

const REFUND_STARTED =
  /\brefund\b.{0,80}?\b(?:initiated|processed\s+from\s+our\s+end|has\s+been\s+processed\s+by|approved|raised|issued|will\s+be\s+(?:credited|reflected|processed))\b|\b(?:initiated|issued|processed)\s+(?:a\s+|the\s+|your\s+)?refund\b|\bcancell?ation\b.{0,80}\brefund\b/i;
const REFUND_DONE_ONLY = /\brefund\b.{0,60}\b(?:has\s+been\s+|is\s+|was\s+)?credited\s+(?:to|in|into)\s+your\b/i;
const MERCHANTS: Array<[RegExp, string]> = [
  [/amazon/i, 'Amazon'],
  [/flipkart/i, 'Flipkart'],
  [/myntra/i, 'Myntra'],
  [/ajio/i, 'AJIO'],
  [/meesho/i, 'Meesho'],
  [/nykaa/i, 'Nykaa'],
  [/swiggy/i, 'Swiggy'],
  [/zomato/i, 'Zomato'],
  [/zepto/i, 'Zepto'],
  [/blinkit/i, 'Blinkit'],
  [/bigbasket|bb\s*now/i, 'BigBasket'],
  [/irctc/i, 'IRCTC'],
  [/makemytrip|\bmmt\b/i, 'MakeMyTrip'],
  [/goibibo/i, 'Goibibo'],
  [/redbus/i, 'redBus'],
  [/\bola\b/i, 'Ola'],
  [/uber/i, 'Uber'],
  [/indigo/i, 'IndiGo'],
  [/air\s*india/i, 'Air India'],
  [/bookmyshow/i, 'BookMyShow'],
  [/paytm/i, 'Paytm'],
  [/phonepe/i, 'PhonePe'],
  [/google\s*pay|gpay/i, 'Google Pay'],
  [/tata\s*cliq/i, 'Tata CLiQ'],
  [/croma/i, 'Croma'],
  [/reliance/i, 'Reliance'],
];
const REF_RE = /\b(?:order\s*(?:id|no\.?|number|#)?|ref(?:erence)?\s*(?:no\.?|id|number|#)?|arn|rrn|pnr|booking\s*(?:id|no\.?))\s*[:.\-]?\s*([A-Z0-9][A-Z0-9-]{5,24})\b/i;
const DAYS_RE = /\b(?:within|in)\s+(\d{1,2})\s*(?:-|to|–)?\s*(\d{1,2})?\s*(working|business|bank(?:ing)?)?\s*days\b/i;

function addWorkingDays(d: Date, n: number): Date {
  const out = new Date(d);
  let left = n;
  while (left > 0) {
    out.setDate(out.getDate() + 1);
    if (out.getDay() !== 0 && out.getDay() !== 6) left--;
  }
  return out;
}

export function parseRefundStarted(text: string): { merchant: string; amount: Paise; reference: string | null; days: number; working: boolean } | null {
  if (!REFUND_STARTED.test(text) || REFUND_DONE_ONLY.test(text)) return null;
  const amount = amountIn(text);
  if (!amount) return null;
  const known = MERCHANTS.find(([re]) => re.test(text))?.[1];
  const merchant = known ?? tidy(/\bfrom\s+([A-Z][A-Za-z0-9&.' -]{2,30}?)(?=\s+(?:for|on|has|is|of|will|against|\.|,))/.exec(text)?.[1]?.trim() ?? 'Merchant');
  const d = DAYS_RE.exec(text);
  const days = d ? Math.min(45, +(d[2] ?? d[1])) : 7;
  return { merchant, amount, reference: REF_RE.exec(text)?.[1]?.toUpperCase() ?? null, days, working: d ? !!d[3] : true };
}

/**
 * Refunds started in messages, matched to the credit that paid them: a credit of the same
 * amount (±₹1) on or after the refund date, within 60 days, preferring one that mentions the
 * merchant or "refund". Each credit settles one refund.
 */
export function trackRefunds(messages: readonly Message[], txns: readonly Transaction[], today: Date = new Date(), settledByUser: ReadonlySet<string> = new Set()): RefundCase[] {
  const started = messages
    .filter((m) => !m.deleted_at && m.category !== 'otp')
    .map((m) => ({ m, p: parseRefundStarted(textOf(m)) }))
    .filter((x): x is { m: Message; p: NonNullable<ReturnType<typeof parseRefundStarted>> } => !!x.p)
    .sort((a, b) => a.m.received_at.localeCompare(b.m.received_at));

  // The same refund is often announced twice (merchant + bank): keep the first.
  const unique: typeof started = [];
  for (const s of started) {
    const dup = unique.find((u) => u.p.amount === s.p.amount && (u.p.merchant === s.p.merchant || (u.p.reference && u.p.reference === s.p.reference)) && Math.abs(new Date(u.m.received_at).getTime() - new Date(s.m.received_at).getTime()) < 5 * DAY);
    if (!dup) unique.push(s);
  }

  const credits = txns.filter((t) => !t.deleted_at && t.status !== 'rejected' && t.direction === 'credit').sort((a, b) => a.txn_at.localeCompare(b.txn_at));
  const used = new Set<string>();
  const out: RefundCase[] = [];
  for (const { m, p } of unique) {
    const start = new Date(m.received_at);
    const expected = p.working ? addWorkingDays(start, p.days) : new Date(start.getTime() + p.days * DAY);
    const candidates = credits.filter((c) => {
      const t = new Date(c.txn_at).getTime();
      return !used.has(c.id) && Math.abs(c.amount - p.amount) <= 100 && t >= start.getTime() - DAY && t <= start.getTime() + 60 * DAY;
    });
    const named = candidates.find((c) => new RegExp(p.merchant.split(' ')[0], 'i').test(`${c.counterparty} ${c.description}`) || /refund|reversal|reversed/i.test(`${c.counterparty} ${c.description}`));
    const credit = named ?? candidates[0] ?? null;
    if (credit) used.add(credit.id);
    const key = `refund:${m.id}`;
    const state: RefundState = credit || settledByUser.has(key) ? 'received' : today.getTime() > expected.getTime() + DAY ? 'overdue' : 'waiting';
    out.push({
      key,
      merchant: p.merchant,
      amount: p.amount,
      initiatedAt: m.received_at,
      expectedBy: `${expected.getFullYear()}-${String(expected.getMonth() + 1).padStart(2, '0')}-${String(expected.getDate()).padStart(2, '0')}`,
      reference: p.reference,
      state,
      creditId: credit?.id ?? null,
      creditAt: credit?.txn_at ?? null,
      messageId: m.id,
      text: m.snippet.slice(0, 300),
    });
  }
  const order: Record<RefundState, number> = { overdue: 0, waiting: 1, received: 2 };
  return out.sort((a, b) => order[a.state] - order[b.state] || b.initiatedAt.localeCompare(a.initiatedAt));
}

/** Complaint text the user can send to the merchant / bank for a late refund. */
export function refundComplaint(r: RefundCase): string {
  const started = new Date(r.initiatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const due = new Date(`${r.expectedBy}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return [
    `Hello ${r.merchant} support,`,
    '',
    `A refund of Rs ${(r.amount / 100).toFixed(2)} was initiated on ${started}${r.reference ? ` (reference ${r.reference})` : ''} and was expected by ${due}, but it has not been credited to my account yet.`,
    'Please share the ARN / UTR number of the refund and credit it at the earliest.',
    '',
    'Thank you.',
  ].join('\n');
}

// =============================================================== 3. autopay / mandates

export type MandateStatus = 'active' | 'paused' | 'cancelled';
export type MandateType = 'upi' | 'nach' | 'card';

export interface Mandate {
  key: string;
  merchant: string;
  type: MandateType;
  /** Maximum per debit, when the setup message said. */
  maxAmount: Paise | null;
  frequency: string | null;
  status: MandateStatus;
  bank: string | null;
  createdAt: string | null;
  lastDebitAt: string | null;
  lastDebitAmount: Paise | null;
  /** From the bank's pre-debit notice ("will be debited on 05-12-2026"). */
  nextDebitOn: IsoDate | null;
  nextDebitAmount: Paise | null;
  events: number;
  howToCancel: string;
}

const MANDATE_WORDS = /\b(?:upi[-\s]?mandate|mandate|e-?mandate|auto\s*-?\s*pay|standing\s+instruction|\bsi\b|e-?nach|\bnach\b|recurring\s+payment|subscription\s+set\s*up)\b/i;
const M_CREATED = /\b(?:successfully\s+)?(?:created|registered|set\s*up|setup|activated|enabled|approved|authori[sz]ed|registration\s+(?:is\s+)?successful)\b/i;
const M_CANCELLED = /\b(?:revoked|cancell?ed|deleted|deactivated|terminated|stopped|disabled)\b/i;
const M_PAUSED = /\b(?:paused|suspended|on\s+hold)\b/i;
const M_UPCOMING = /\b(?:will\s+be\s+(?:auto[-\s]?)?debited|scheduled\s+(?:for|on)|due\s+(?:on|for)\s+(?:auto[-\s]?)?debit|pre[-\s]?debit|upcoming\s+(?:auto\s*pay|debit|mandate))\b/i;
const M_EXECUTED = /\b(?:debited|deducted|paid|executed|processed|successful(?:ly)?\s+(?:debited|paid|executed))\b/i;
const M_FAILED = /\b(?:failed|declined|unsuccessful|could\s+not\s+be|insufficient)\b/i;
const M_FREQ = /\b(daily|weekly|fortnightly|monthly|quarterly|half[-\s]?yearly|yearly|annually|as\s+and\s+when\s+presented|one[-\s]?time)\b/i;
const M_STOP = String.raw`(?=\s+(?:for|from|on|of|is|has|was|with|will|via|up\s*to|upto|max|frequency|umrn|ref|a\/c|ac|account|using|through|starting|valid|debit|\(|\.|,|-\s)|[.,(]|\s*$)`;
/** Strong words first ("towards NETFLIX", "in favour of"), then weaker ones ("for Spotify"). */
const M_MERCHANTS = [
  new RegExp(String.raw`\b(?:towards|in\s+favou?r\s+of|merchant|payee|beneficiary)\s*:?\s+([A-Za-z][A-Za-z0-9&.' -]{1,40}?)` + M_STOP, 'i'),
  new RegExp(String.raw`\b(?:for|to|by)\s+([A-Za-z][A-Za-z0-9&.' -]{1,40}?)` + M_STOP, 'gi'),
];
const NOT_MERCHANT = /^(?:rs|inr|your|the|a|an|upi|mandate|autopay|auto pay|you|account|a\/c|amount|payment|debit|is|has|be|successfully)\b/i;

function mandateMerchant(text: string): string | null {
  const known = MERCHANTS.find(([re]) => re.test(text))?.[1];
  if (known) return known;
  const strong = M_MERCHANTS[0].exec(text)?.[1];
  if (strong && !NOT_MERCHANT.test(strong)) return strong;
  const weak = M_MERCHANTS[1];
  weak.lastIndex = 0;
  for (let m = weak.exec(text); m; m = weak.exec(text)) if (!NOT_MERCHANT.test(m[1])) return m[1];
  return null;
}
const DATE_ON = /\bon\s+(\d{1,2})[-/.\s]([A-Za-z]{3}|\d{1,2})[-/.\s,]*(\d{2,4})?\b/i;

function upcomingDate(text: string, receivedAt: Date): IsoDate | null {
  const m = DATE_ON.exec(text);
  if (!m) return null;
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const mon = /^\d+$/.test(m[2]) ? +m[2] : months.indexOf(m[2].toLowerCase()) + 1;
  if (mon < 1 || mon > 12) return null;
  let y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : receivedAt.getFullYear();
  if (!m[3] && new Date(y, mon - 1, +m[1]) < new Date(receivedAt.getTime() - 5 * DAY)) y++;
  return `${y}-${String(mon).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
}

function mandateType(text: string): MandateType {
  if (/\b(?:e-?nach|nach|ecs|umrn)\b/i.test(text)) return 'nach';
  if (/\bcard\b|\bstanding\s+instruction\b|\bsi\b/i.test(text) && !/\bupi\b/i.test(text)) return 'card';
  return 'upi';
}

function howToCancel(type: MandateType, bank: string | null): string {
  switch (type) {
    case 'upi':
      return 'Open the UPI app you approved it in (PhonePe, Google Pay, Paytm, BHIM or your bank app) → AutoPay / Mandates → choose it → Cancel or Pause. Cancelling with the merchant alone may not stop the mandate.';
    case 'nach':
      return `e-NACH mandates are cancelled through ${bank ?? 'your bank'}: net banking → e-Mandate / NACH → Cancel, or a written request at the branch. Also stop it with the company (SIP, loan, insurance) so they do not present it again.`;
    case 'card':
      return `Card standing instructions: ${bank ?? 'your bank'} card section in the app or net banking → Standing Instructions / SI Hub → Delete. Remove the saved card on the merchant’s site too.`;
  }
}

/** One entry per merchant + type, built from setup, pre-debit, debit and cancel messages. */
export function buildMandates(messages: readonly Message[], today: Date = new Date()): Mandate[] {
  const map = new Map<string, Mandate>();
  const list = messages.filter((m) => !m.deleted_at && m.category !== 'otp' && MANDATE_WORDS.test(textOf(m))).sort((a, b) => a.received_at.localeCompare(b.received_at));
  for (const m of list) {
    const text = textOf(m).replace(/\s+/g, ' ');
    // IPO / ASBA blocks use the mandate word too: not recurring payments.
    if (/\b(?:ipo|asba|bid|allotment|block(?:ed)?\s+(?:rs|inr|₹|amount))\b/i.test(text)) continue;
    const raw = mandateMerchant(text);
    if (!raw) continue;
    const knownName = MERCHANTS.some(([, name]) => name === raw);
    const merchant = knownName ? raw : tidy(raw.replace(/\b(?:pvt|private|ltd|limited|india)\b\.?/gi, ''));
    if (!merchant || /^(?:your|the|a|an|upi|mandate|autopay|rs|inr)$/i.test(merchant)) continue;
    const type = mandateType(text);
    const key = `${type}:${merchant.toLowerCase()}`;
    const bank = detectBank(m.sender, text)?.name ?? null;
    const cur: Mandate = map.get(key) ?? {
      key, merchant, type, maxAmount: null, frequency: null, status: 'active', bank, createdAt: null, lastDebitAt: null, lastDebitAmount: null, nextDebitOn: null, nextDebitAmount: null, events: 0, howToCancel: howToCancel(type, bank),
    };
    cur.events++;
    cur.bank ??= bank;
    const amount = amountIn(text);
    const freq = M_FREQ.exec(text)?.[1];
    if (freq) cur.frequency = freq.toLowerCase().replace(/\s+/g, ' ');
    if (M_CANCELLED.test(text)) {
      cur.status = 'cancelled';
      cur.nextDebitOn = null;
    } else if (M_PAUSED.test(text)) {
      cur.status = 'paused';
    } else if (M_UPCOMING.test(text)) {
      cur.status = 'active';
      cur.nextDebitOn = upcomingDate(text, new Date(m.received_at));
      cur.nextDebitAmount = amount;
    } else if (M_EXECUTED.test(text) && !M_FAILED.test(text) && !M_CREATED.test(text)) {
      cur.status = 'active';
      cur.lastDebitAt = m.received_at;
      cur.lastDebitAmount = amount;
      if (cur.nextDebitOn && cur.nextDebitOn <= m.received_at.slice(0, 10)) cur.nextDebitOn = null;
    } else if (M_CREATED.test(text)) {
      cur.status = 'active';
      cur.createdAt ??= m.received_at;
      if (amount) cur.maxAmount = amount;
    }
    map.set(key, cur);
  }
  const todayIso = today.toISOString().slice(0, 10);
  for (const m of map.values()) if (m.nextDebitOn && m.nextDebitOn < todayIso) m.nextDebitOn = null;
  const order: Record<MandateStatus, number> = { active: 0, paused: 1, cancelled: 2 };
  return [...map.values()].sort((a, b) => order[a.status] - order[b.status] || (a.nextDebitOn ?? '9').localeCompare(b.nextDebitOn ?? '9') || a.merchant.localeCompare(b.merchant));
}
