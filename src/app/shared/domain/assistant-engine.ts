/**
 * On-device answer engine for the AI Financial Assistant.
 *
 * Questions are parsed with rules (time period, topic such as "internet bill", category,
 * payee keyword, account, grouping) and answered from the user's own records:
 * transactions, manual expenses, bill payments and bank/bill messages. Every figure is an
 * exact sum of matching records, and nothing leaves the phone.
 */
import { AssistantItem, AssistantReply } from '../models/assistant';
import {
  BankAccount,
  Bill,
  BillPayment,
  BillType,
  Expense,
  InsurancePolicy,
  Loan,
  Message,
  OtpCode,
  Paise,
  Subscription,
  Transaction,
  TransactionCategory,
  TxnChannel,
} from '../models/domain';
import { parseBankAlert } from './bank-alert-parser';
import { nonTransactionReason } from './txn-filter';
import { describeTransaction } from './txn-label';
import { computeBalances, suggestSettlements } from './trip/balances';
import { formatMoney } from './trip/money';
import { Trip, TripExpense, TripMember, TripSettlement } from '../models/trips';
import { computeBillStatus, isOpen } from './bill-status';
import { daysBetween, fromIsoDate, relativeDue, shortDate } from './dates';
import { nextEmiDate } from './loan-math';
import { formatInr } from './money';

export interface AssistantData {
  transactions: readonly Transaction[];
  messages: readonly Message[];
  transaction_categories: readonly TransactionCategory[];
  bank_accounts: readonly BankAccount[];
  bills: readonly Bill[];
  bill_payments: readonly BillPayment[];
  loans: readonly Loan[];
  subscriptions: readonly Subscription[];
  insurance_policies: readonly InsurancePolicy[];
  expenses: readonly Expense[];
  /** Optional extras the app passes when available. */
  otp_codes?: readonly OtpCode[];
  trips?: TripData;
  /** Signed-in user id (to find "me" in trips). */
  me?: string | null;
}

export interface TripData {
  trips: readonly Trip[];
  members: readonly TripMember[];
  expenses: readonly TripExpense[];
  settlements: readonly TripSettlement[];
}

export interface LocalAnswer {
  reply: AssistantReply;
  /** False when the question was not understood (the reply is then a help message). */
  understood: boolean;
}

export const DEFAULT_SUGGESTIONS = ['Category-wise spending this month', 'Internet bill this year', 'Pending bills', 'Next EMI?', 'My savings', 'Biggest expenses last month'];

// ---------------------------------------------------------------------------------------
// Topics: common spending/income areas, matched against payee, note, category and message text.

export interface Topic {
  key: string;
  label: string;
  terms: RegExp;
  billTypes?: BillType[];
  channel?: TxnChannel;
  income?: boolean;
  /** Brand names as they appear inside UPI ids / merchant codes (no word boundaries), e.g. actfibernet@icici. */
  brands?: RegExp;
}

export function topicHit(t: Topic, text: string): boolean {
  return t.terms.test(text) || (!!t.brands && t.brands.test(text));
}

export const TOPICS: Topic[] = [
  { key: 'internet', label: 'Internet / broadband', billTypes: ['internet'], brands: /(actfibernet|airtelbroadband|airtelxstream|jiofiber|hathway|excitel|tikona|youbroadband|spectranet)/i, terms: /\b(internet|broadband|wi-?fi|fib(?:er|re)(?:net)?|xstream|hathway|excitel|tikona|act fibernet|jio ?fiber|airtel fiber|ftth)\b/i },
  {
    key: 'electricity',
    label: 'Electricity',
    billTypes: ['electricity'],
    brands: /(bescom|tneb|tangedco|msedcl|mahadiscom|tatapower|adanielectric|bsesrajdhani|bsesyamuna|apspdcl|tsspdcl|apepdcl|kseb|torrentpower|uppcl|electricity)/i,
    terms: /\b(electricity|electric|power bill|current bill|bescom|tneb|tangedco|msedcl|mahadiscom|tata power|adani electricity|bses|apspdcl|tsspdcl|apepdcl|tsnpdcl|kseb|cesc|uppcl|torrent power|discom)\b/i,
  },
  { key: 'mobile', label: 'Mobile recharge / bill', billTypes: ['mobile_prepaid', 'mobile_postpaid'], terms: /\b(mobile|recharge|prepaid|postpaid|airtel|jio|vodafone|vi|bsnl)\b/i },
  { key: 'dth', label: 'DTH / cable TV', billTypes: ['dth'], brands: /(tataplay|tatasky|dishtv|d2h|sundirect)/i, terms: /\b(dth|tata ?play|tata ?sky|dish ?tv|d2h|sun direct|cable tv)\b/i },
  { key: 'gas', label: 'Gas / LPG', billTypes: ['gas'], terms: /\b(gas|lpg|indane|hp gas|bharat ?gas|cylinder|mahanagar gas|igl|png)\b/i },
  { key: 'water', label: 'Water', billTypes: ['water'], terms: /\b(water|jal board|bwssb|hmwssb)\b/i },
  { key: 'rent', label: 'Rent', billTypes: ['rent'], terms: /\b(rent|house rent|landlord|nobroker)\b/i },
  { key: 'maintenance', label: 'Maintenance', billTypes: ['maintenance'], terms: /\b(maintenance|society|mygate|nobrokerhood)\b/i },
  { key: 'credit_card_bill', label: 'Credit card bill', billTypes: ['credit_card'], terms: /\b(credit ?card (?:bill|payment|dues?)|card bill|cc bill|cc payment)\b/i },
  { key: 'fuel', label: 'Fuel', terms: /\b(fuel|petrol|diesel|indian ?oil|iocl|hpcl|bpcl|bharat petroleum|shell)\b/i },
  { key: 'food', label: 'Food & dining', brands: /(swiggy|zomato|eatsure|dominos)/i, terms: /\b(food|swiggy|zomato|restaurants?|dining|cafe|eatsure|domino'?s|pizza|kfc|mcdonald'?s|burger)\b/i },
  { key: 'groceries', label: 'Groceries', brands: /(bigbasket|blinkit|grofers|zepto|instamart|jiomart|dmart)/i, terms: /\b(grocer(?:y|ies)|bigbasket|blinkit|zepto|dmart|instamart|jiomart|supermarket|kirana)\b/i },
  { key: 'shopping', label: 'Shopping', brands: /(amazon|flipkart|myntra|ajio|meesho|nykaa)/i, terms: /\b(shopping|amazon|flipkart|myntra|ajio|meesho|nykaa|tata cliq)\b/i },
  { key: 'travel', label: 'Travel', brands: /(uber|olacabs|olamoney|rapido|irctc|makemytrip|goibibo|redbus|fastag)/i, terms: /\b(travel|uber|ola|rapido|irctc|railways?|train|flights?|indigo|air india|makemytrip|goibibo|redbus|cab|metro|toll|fastag)\b/i },
  { key: 'insurance', label: 'Insurance', terms: /\b(insurance|premium|lic)\b/i },
  { key: 'emi', label: 'EMI & loans', terms: /\b(emi|emis|loans?|instal(?:l)?ments?)\b/i },
  { key: 'subscriptions', label: 'Subscriptions', brands: /(netflix|spotify|hotstar|primevideo|youtubepremium|sonyliv)/i, terms: /\b(subscriptions?|netflix|prime video|hotstar|spotify|youtube premium|zee5|sonyliv|apple\.com)\b/i },
  { key: 'medical', label: 'Medical', terms: /\b(medical|medicines?|pharmacy|hospital|doctor|apollo|pharmeasy|1mg|netmeds|clinic|diagnostic)\b/i },
  { key: 'education', label: 'Education', billTypes: ['education'], terms: /\b(education|school|college|tuition|fees|course|udemy)\b/i },
  { key: 'atm', label: 'ATM cash', channel: 'atm', terms: /\b(atm|cash withdrawal)\b/i },
  { key: 'salary', label: 'Salary', income: true, terms: /\b(salary|payroll|sal cr)\b/i },
  { key: 'refund', label: 'Refunds', income: true, terms: /\b(refunds?|reversal|reversed|cashback)\b/i },
  { key: 'interest', label: 'Interest', income: true, terms: /\b(interest|int\.? cr)\b/i },
];

// ---------------------------------------------------------------------------------------
// Periods

export interface Period {
  from: Date;
  to: Date;
  label: string;
}

const WORD_NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayEnd = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

export function parsePeriod(question: string, today: Date = new Date()): Period | null {
  const q = question.toLowerCase();
  const y = today.getFullYear();
  const m = today.getMonth();
  const end = dayEnd(today);

  if (/\btoday\b/.test(q)) return { from: dayStart(today), to: end, label: 'today' };
  if (/\byesterday\b/.test(q)) {
    const d = new Date(y, m, today.getDate() - 1);
    return { from: d, to: dayEnd(d), label: 'yesterday' };
  }

  // Financial year (India: April to March).
  const fyStart = m >= 3 ? y : y - 1;
  if (/\b(?:last|previous|past)\s+(?:financial year|fy)\b/.test(q)) {
    return { from: new Date(fyStart - 1, 3, 1), to: dayEnd(new Date(fyStart, 2, 31)), label: `in FY ${fyStart - 1}-${String(fyStart).slice(2)}` };
  }
  if (/\b(?:this|current)?\s*(?:financial year|fy)\b/.test(q)) return { from: new Date(fyStart, 3, 1), to: end, label: 'this financial year' };

  const rel = q.match(/\b(?:last|past|previous|recent)\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an)?\s*(day|week|month|year)s?\b/);
  if (rel) {
    const n = rel[1] ? (WORD_NUMBERS[rel[1]] ?? Number(rel[1])) : null;
    const unit = rel[2];
    if (n === null && unit === 'month') return { from: new Date(y, m - 1, 1), to: dayEnd(new Date(y, m, 0)), label: 'last month' };
    if (n === null && unit === 'year') return { from: new Date(y - 1, 0, 1), to: dayEnd(new Date(y - 1, 11, 31)), label: `last year (${y - 1})` };
    const count = Math.max(1, n ?? 1);
    if (unit === 'day') return { from: dayStart(new Date(y, m, today.getDate() - count + 1)), to: end, label: count === 1 ? 'today' : `in the last ${count} days` };
    if (unit === 'week') return { from: dayStart(new Date(y, m, today.getDate() - count * 7 + 1)), to: end, label: count === 1 ? 'in the last 7 days' : `in the last ${count} weeks` };
    if (unit === 'month') return { from: new Date(y, m - (count - 1), 1), to: end, label: count === 1 ? 'this month' : `in the last ${count} months` };
    return { from: new Date(y - (count - 1), 0, 1), to: end, label: count === 1 ? 'this year' : `in the last ${count} years` };
  }

  if (/\b(?:this|current)\s+week\b/.test(q)) {
    const back = (today.getDay() + 6) % 7; // Monday start
    return { from: dayStart(new Date(y, m, today.getDate() - back)), to: end, label: 'this week' };
  }
  if (/\b(?:this|current)\s+month\b|\bmonth to date\b|\bthis mon\b/.test(q)) return { from: new Date(y, m, 1), to: end, label: 'this month' };
  if (/\b(?:this|current)\s+year\b|\bytd\b|\byear to date\b/.test(q)) return { from: new Date(y, 0, 1), to: end, label: 'this year' };

  const named = q.match(new RegExp(`\\b(?:in|for|during|of|on|since)\\s+${MONTH_RE}(?:\\s*,?\\s*(20\\d{2}))?\\b|\\b${MONTH_RE}\\s*,?\\s*(20\\d{2})\\b`));
  if (named) {
    const word = named[1] ?? named[3];
    const yearText = named[2] ?? named[4];
    const mi = MONTHS.indexOf(word.slice(0, 3));
    const year = yearText ? Number(yearText) : mi > m ? y - 1 : y;
    const from = new Date(year, mi, 1);
    const to = dayEnd(new Date(year, mi + 1, 0));
    return { from, to: to > end ? end : to, label: `in ${monthName.format(from)}` };
  }

  const yr = q.match(/\b(20\d{2})\b/);
  if (yr) {
    const year = Number(yr[1]);
    const to = dayEnd(new Date(year, 11, 31));
    return { from: new Date(year, 0, 1), to: to > end ? end : to, label: `in ${year}` };
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// Question parsing

type Group = 'category' | 'month' | 'account' | null;

interface Query {
  direction: 'debit' | 'credit' | null;
  topics: Topic[];
  categoryIds: Set<string>;
  categoryNames: string[];
  keyword: string | null;
  accountIds: Set<string>;
  accountLabel: string | null;
  channel: TxnChannel | null;
  period: Period | null;
  group: Group;
  biggest: boolean;
}

const STOP = new Set(['my', 'the', 'a', 'an', 'it', 'me', 'i', 'all', 'total', 'bill', 'bills', 'payment', 'payments', 'this', 'last', 'that', 'what', 'how', 'much', 'month', 'year', 'week', 'months', 'years', 'date']);

function parseQuery(question: string, data: AssistantData, today: Date): Query {
  const q = question.toLowerCase();
  const topics = TOPICS.filter((t) => t.terms.test(q));

  const categoryIds = new Set<string>();
  const categoryNames: string[] = [];
  for (const c of data.transaction_categories) {
    const name = c.name.toLowerCase();
    const first = name.split(/[\s&/]+/)[0];
    if ((name.length >= 3 && q.includes(name)) || (first.length >= 4 && new RegExp(`\\b${escapeRe(first)}\\b`).test(q))) {
      categoryIds.add(c.id);
      categoryNames.push(c.name);
    }
  }

  const accountIds = new Set<string>();
  let accountLabel: string | null = null;
  const wantsCard = /\bcredit ?cards?\b/.test(q) && !topics.some((t) => t.key === 'credit_card_bill');
  for (const a of data.bank_accounts) {
    const token = a.bank_name.toLowerCase().split(/\s+/)[0];
    const byName = token.length >= 3 && new RegExp(`\\b${escapeRe(token)}\\b`).test(q);
    const byLast4 = new RegExp(`\\b${a.last4}\\b`).test(q);
    const typeOk = !wantsCard || a.account_type === 'credit_card';
    if ((byName || byLast4) && typeOk) {
      accountIds.add(a.id);
      accountLabel = accountIds.size === 1 ? `${a.bank_name} ••${a.last4}` : 'the selected accounts';
    }
  }
  if (wantsCard && !accountIds.size) {
    for (const a of data.bank_accounts.filter((x) => x.account_type === 'credit_card')) accountIds.add(a.id);
    if (accountIds.size) accountLabel = 'your credit cards';
  }

  let channel: TxnChannel | null = null;
  if (/\bupi\b|gpay|google pay|phonepe|paytm/.test(q)) channel = 'upi';
  else if (/\bneft\b/.test(q)) channel = 'neft';
  else if (/\bimps\b/.test(q)) channel = 'imps';
  else if (/\bnet ?banking\b/.test(q)) channel = 'netbanking';
  else if (wantsCard && !accountIds.size) channel = 'card';

  const creditWords = /\b(receiv\w*|got|credited|credits|incom\w*|earn\w*|deposit\w*)\b/.test(q);
  const debitWords = /\b(paid|pay|paying|spen[dt]\w*|debited|debits|expens\w*|cost\w*|bought|purchas\w*|bills?|outgo\w*|send|sent|sending|transferr?\w*|gave|give|given|lent)\b/.test(q);
  let direction: Query['direction'] = null;
  if (topics.length && topics.every((t) => t.income)) direction = 'credit';
  else if (creditWords && !debitWords) direction = 'credit';
  else if (debitWords && !creditWords) direction = 'debit';
  else if (topics.length) direction = 'debit';

  let group: Group = null;
  if (/\b(bank|account)[- ]?wise\b|\bby (bank|account)s?\b|\beach (bank|account)\b|\bper (bank|account)\b/.test(q)) group = 'account';
  else if (/\bmonth[- ]?wise\b|\bmonthly\b|\bper month\b|\beach month\b|\bby month\b|\bmonth by month\b/.test(q)) group = 'month';
  else if (/\bcategor(y|ies)\b|\bbreak ?down\b|\bwhere (did|do|have) i spen[dt]\b|\bspent (the )?most\b|\btop spend\w*\b/.test(q)) group = 'category';

  const biggest = /\b(biggest|largest|highest|top|costliest|most expensive|maximum|max)\b/.test(q) && !group;

  let keyword: string | null = null;
  if (!topics.length && !categoryIds.size) {
    const m = q.match(/\b(?:to|on|for|from|at|with|towards)\s+([a-z0-9&.' -]{2,40}?)(?=\s+(?:in|this|last|past|during|since|over|for|from|so|bill|bills|payments?|till|until|upto)\b|[?.!,]|$)/);
    const cand = m?.[1]
      ?.split(/\s+/)
      .filter((w) => !STOP.has(w))
      .join(' ')
      .trim();
    if (cand && cand.length >= 2 && !/^\d+$/.test(cand) && !parsePeriod(cand, today) && !/^(upi|neft|imps|card|cards|credit card|credit cards|bank|account|accounts)$/.test(cand)) keyword = cand;
  }

  return { direction, topics, categoryIds, categoryNames, keyword, accountIds, accountLabel, channel, period: parsePeriod(q, today), group, biggest };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------------------
// Matching records

interface Rec {
  at: Date;
  amount: Paise;
  direction: 'debit' | 'credit';
  title: string;
  account: string;
  group: string;
  review: boolean;
  link?: string;
}

const live = <T extends { deleted_at?: string | null }>(rows: readonly T[]) => rows.filter((r) => !r.deleted_at);

const PAID_TEXT = /\b(paid|payment (?:of|received|successful|done)|successfully paid|debited|spent|charged|recharge (?:of|successful|done)|has been processed)\b/i;
const DUE_TEXT = /\b(due|overdue|reminder|will be debited|is generated|pay now|pay by)\b/i;
const AMOUNT_TEXT = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;

function collect(query: Query, data: AssistantData): Rec[] {
  const categories = new Map(data.transaction_categories.map((c) => [c.id, c]));
  const accounts = new Map(data.bank_accounts.map((a) => [a.id, a]));
  const messages = new Map(live(data.messages).map((m) => [m.id, m]));
  const billsById = new Map(data.bills.map((b) => [b.id, b]));
  const billTypeByTxn = new Map<string, BillType>();
  for (const p of live(data.bill_payments)) {
    const b = billsById.get(p.bill_id);
    if (p.transaction_id && b) billTypeByTxn.set(p.transaction_id, b.bill_type);
  }
  const p = query.period;
  const inPeriod = (d: Date) => !p || (d >= p.from && d <= p.to);
  const filtered = query.topics.length > 0 || query.categoryIds.size > 0 || !!query.keyword;
  const accountName = (id: string | null) => {
    const a = id ? accounts.get(id) : null;
    return a ? `${a.bank_name} ••${a.last4}` : 'Cash / other';
  };

  const topicOf = (text: string, billType: BillType | null, channel: TxnChannel | null) =>
    TOPICS.find((t) => (billType && t.billTypes?.includes(billType)) || (t.channel && t.channel === channel) || topicHit(t, text));

  const matches = (text: string, categoryId: string | null, billType: BillType | null, channel: TxnChannel | null) => {
    if (!filtered) return true;
    if (categoryId && query.categoryIds.has(categoryId)) return true;
    if (query.topics.some((t) => (billType && t.billTypes?.includes(billType)) || (t.channel && t.channel === channel) || topicHit(t, text))) return true;
    if (query.keyword && text.toLowerCase().includes(query.keyword)) return true;
    return false;
  };

  const out: Rec[] = [];
  const linkedMessages = new Set<string>();

  for (const t of live(data.transactions)) {
    if (t.source_message_id) linkedMessages.add(t.source_message_id);
    if (t.status === 'rejected') continue;
    if (t.is_self_transfer && !query.keyword && !query.accountIds.size) continue;
    if (query.direction && t.direction !== query.direction) continue;
    if (query.accountIds.size && !(t.bank_account_id && query.accountIds.has(t.bank_account_id))) continue;
    if (query.channel && t.channel !== query.channel) continue;
    const at = new Date(t.txn_at);
    if (!inPeriod(at)) continue;
    const cat = t.category_id ? categories.get(t.category_id) : undefined;
    const msg = t.source_message_id ? messages.get(t.source_message_id) : undefined;
    const text = `${t.counterparty} ${t.description} ${t.reference ?? ''} ${cat?.name ?? ''} ${msg ? `${msg.sender} ${msg.subject} ${msg.snippet}` : ''}`;
    const billType = billTypeByTxn.get(t.id) ?? null;
    // Payments linked to a loan / policy count as EMI / insurance even if the alert never says so.
    const linkedHit = (!!t.linked_loan_id && query.topics.some((x) => x.key === 'emi')) || (!!t.linked_policy_id && query.topics.some((x) => x.key === 'insurance'));
    if (!linkedHit && !matches(text, t.category_id, billType, t.channel)) continue;
    out.push({
      at,
      amount: t.amount,
      direction: t.direction,
      title: describeTransaction(t, msg ?? null, t.bank_account_id ? (accounts.get(t.bank_account_id) ?? null) : null).label,
      account: accountName(t.bank_account_id),
      link: `/finance/transactions/${t.id}`,
      group: cat?.name ?? topicOf(text, billType, t.channel)?.label ?? (t.direction === 'credit' ? 'Other income' : 'Other'),
      review: t.status === 'suggested',
    });
  }

  // Cash / manual expenses.
  if (query.direction !== 'credit' && !query.accountIds.size && (!query.channel || query.channel === 'upi')) {
    for (const e of live(data.expenses)) {
      if (query.channel && e.payment_mode !== query.channel) continue;
      const at = fromIsoDate(e.spent_on);
      if (!inPeriod(at)) continue;
      const cat = e.category_id ? categories.get(e.category_id) : undefined;
      const text = `${e.note} ${cat?.name ?? ''}`;
      if (!matches(text, e.category_id, null, null)) continue;
      out.push({ at, amount: e.amount, direction: 'debit', title: e.note || cat?.name || 'Expense', account: 'Cash / other', group: cat?.name ?? topicOf(text, null, null)?.label ?? 'Other', review: false });
    }
  }

  // Bill payments recorded without a bank transaction.
  if (query.direction !== 'credit' && !query.accountIds.size && !query.channel) {
    for (const bp of live(data.bill_payments)) {
      if (bp.transaction_id) continue;
      const b = billsById.get(bp.bill_id);
      if (!b) continue;
      const at = new Date(bp.paid_at);
      if (!inPeriod(at)) continue;
      const text = `${b.provider} ${b.bill_type} bill`;
      if (!matches(text, null, b.bill_type, null)) continue;
      out.push({ at, amount: bp.paid_amount, direction: 'debit', title: `${b.provider} bill`, account: 'Bill payment', group: topicOf(text, b.bill_type, null)?.label ?? 'Bills', review: !bp.confirmed });
    }
  }

  // Payment messages (SMS / email) that never became a transaction.
  if (filtered && !query.accountIds.size && !query.channel) {
    for (const m of messages.values()) {
      if (linkedMessages.has(m.id) || m.category === 'otp' || m.category === 'spam' || m.category === 'personal') continue;
      const at = new Date(m.received_at);
      if (!inPeriod(at)) continue;
      const text = `${m.sender} ${m.subject} ${m.snippet}`;
      if (!matches(text, null, null, null)) continue;
      // IPO/mandate requests, blocked amounts, dues etc. never count as money paid or received.
      if (nonTransactionReason(`${m.subject}\n${m.snippet}`)) continue;
      const parsed = parseBankAlert(m.snippet);
      let amount: Paise | null = null;
      let direction: 'debit' | 'credit' = 'debit';
      if (parsed) {
        amount = parsed.amount;
        direction = parsed.direction;
      } else if (PAID_TEXT.test(text) && !DUE_TEXT.test(text)) {
        const a = text.match(AMOUNT_TEXT);
        if (a) amount = Math.round(Number(a[1].replace(/,/g, '')) * 100);
      }
      if (!amount || amount <= 0) continue;
      if (query.direction && direction !== query.direction) continue;
      out.push({ at, amount, direction, title: m.subject || m.sender, account: m.channel === 'email' ? `Email · ${m.sender}` : `SMS · ${m.sender}`, group: topicOf(text, null, null)?.label ?? 'Other', review: true, link: `/messages/${m.id}` });
    }
  }

  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

// ---------------------------------------------------------------------------------------
// Answering

const reply = (answer: string, items: AssistantItem[] = [], total: Paise | null = null, totalLabel: string | null = null, suggestions = DEFAULT_SUGGESTIONS.slice(0, 4)): AssistantReply => ({
  answer,
  items,
  total,
  totalLabel,
  suggestions,
});

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthShort = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' });

function grouped(recs: Rec[], keyOf: (r: Rec) => string, labelOf: (r: Rec) => string, sort: 'amount' | 'key'): AssistantItem[] {
  const map = new Map<string, { label: string; amount: number; n: number; review: number }>();
  for (const r of recs) {
    const k = keyOf(r);
    const g = map.get(k) ?? { label: labelOf(r), amount: 0, n: 0, review: 0 };
    g.amount += r.amount;
    g.n++;
    if (r.review) g.review++;
    map.set(k, g);
  }
  const rows = [...map.entries()].sort((a, b) => (sort === 'amount' ? b[1].amount - a[1].amount : b[0].localeCompare(a[0])));
  return rows.map(([, g]) => ({ label: g.label, amount: g.amount, detail: plural(g.n, 'payment') + (g.review ? `, ${g.review} to review` : '') }));
}

function subjectLabel(query: Query): string {
  if (query.topics.length) return query.topics.map((t) => t.label.toLowerCase()).join(' and ');
  if (query.categoryNames.length) return query.categoryNames.join(' and ');
  if (query.keyword) return `"${query.keyword}"`;
  return '';
}

function answerQuery(query: Query, data: AssistantData, today: Date): AssistantReply {
  const hasFilter = query.topics.length > 0 || query.categoryIds.size > 0 || !!query.keyword;
  if (!query.period && (!hasFilter || query.group === 'category')) {
    query.period = { from: new Date(today.getFullYear(), today.getMonth(), 1), to: dayEnd(today), label: 'this month' };
  }
  if (!query.direction && (query.group === 'category' || query.biggest)) query.direction = 'debit';
  const periodText = query.period?.label ?? 'across all your records';
  const recs = collect(query, data);
  const subject = subjectLabel(query);
  const where = query.accountLabel ? ` on ${query.accountLabel}` : query.channel ? ` by ${query.channel.toUpperCase()}` : '';

  // Income vs expenses overview.
  if (!query.direction) {
    const income = recs.filter((r) => r.direction === 'credit' && !r.review).reduce((s, r) => s + r.amount, 0);
    const spent = recs.filter((r) => r.direction === 'debit' && !r.review).reduce((s, r) => s + r.amount, 0);
    if (hasFilter) {
      const all = recs.reduce((s, r) => s + (r.direction === 'credit' ? r.amount : -r.amount), 0);
      return reply(
        recs.length ? `I found ${plural(recs.length, 'transaction')} for ${subject}${where} ${periodText}.` : `I couldn't find any transactions for ${subject}${where} ${periodText}.`,
        recs.slice(0, 10).map(itemOf),
        recs.length ? all : null,
        recs.length ? 'Net (in − out)' : null,
        ['Category-wise spending this month', 'Biggest expenses last month', 'My savings'],
      );
    }
    return reply(
      `Here's your summary ${periodText}${where}:`,
      [
        { label: 'Income', amount: income, detail: 'Salary, refunds and other credits' },
        { label: 'Expenses', amount: spent, detail: 'Excludes transfers between your own accounts' },
      ],
      income - spent,
      'Savings',
      ['Category-wise spending this month', 'How much did I spend last month?', 'Bank-wise spending'],
    );
  }

  const verb = query.direction === 'credit' ? 'received' : 'spent';
  const total = recs.reduce((s, r) => s + r.amount, 0);
  const review = recs.filter((r) => r.review).length;
  const reviewNote = review ? ` (${review} found in messages or not yet reviewed)` : '';

  if (!recs.length) {
    const what = subject ? `${query.direction === 'credit' ? 'money received for' : 'payments for'} ${subject}` : query.direction === 'credit' ? 'income' : 'spending';
    return reply(`I couldn't find any ${what}${where} ${periodText}. If you pay it from another account, connect that email or share the SMS to Nexora.`, [], null, null, [
      'Category-wise spending this month',
      'How much did I spend this year?',
      'Pending bills',
    ]);
  }

  let items: AssistantItem[];
  if (query.group === 'category') items = grouped(recs, (r) => r.group, (r) => r.group, 'amount');
  else if (query.group === 'account') items = grouped(recs, (r) => r.account, (r) => r.account, 'amount');
  else if (query.group === 'month') items = grouped(recs, (r) => monthKey(r.at), (r) => monthShort.format(r.at), 'key');
  else if (query.biggest) items = [...recs].sort((a, b) => b.amount - a.amount).slice(0, 5).map(itemOf);
  else {
    const months = new Set(recs.map((r) => monthKey(r.at))).size;
    items = recs.length > 10 && months > 1 ? grouped(recs, (r) => monthKey(r.at), (r) => monthShort.format(r.at), 'key') : recs.slice(0, 10).map(itemOf);
  }

  const forWhat = subject ? ` on ${subject}` : '';
  const head = query.biggest
    ? `Your biggest ${query.direction === 'credit' ? 'credits' : 'expenses'}${forWhat}${where} ${periodText}:`
    : query.group === 'category'
      ? `You ${verb} ${formatInr(total)}${where} ${periodText}. Here it is by category:`
      : `You ${verb} ${formatInr(total)}${forWhat}${where} ${periodText}, across ${plural(recs.length, query.direction === 'credit' ? 'credit' : 'payment')}${reviewNote}.`;
  const more = !query.group && !query.biggest && items.length === 10 && recs.length > 10 ? ` Showing the latest 10 of ${recs.length}.` : '';

  return reply(head + more, items, total, query.direction === 'credit' ? 'Total received' : 'Total spent', followUps(query));
}

function itemOf(r: Rec): AssistantItem {
  return { label: r.title, amount: r.amount, detail: `${shortDate(r.at.toISOString())} ${r.at.getFullYear()} · ${r.account}${r.review ? ' · to review' : ''}`, link: r.link ?? null };
}

function followUps(query: Query): string[] {
  const s: string[] = [];
  const subject = query.topics[0]?.label.split(' /')[0].toLowerCase() ?? query.categoryNames[0] ?? query.keyword;
  if (subject && query.group !== 'month') s.push(`${subject} month-wise this year`);
  if (query.group !== 'category') s.push(`Category-wise ${query.period?.label.replace(/^in /, '') ?? 'this month'}`);
  s.push('Biggest expenses last month', 'Pending bills');
  return s.slice(0, 4);
}

// ---------------------------------------------------------------------------------------
// Fixed intents (bills due, EMIs, subscriptions, policies)

function pendingBills(data: AssistantData, today: Date): AssistantReply {
  const open = live(data.bills)
    .filter((b) => b.status !== 'rejected')
    .map((b) => computeBillStatus(b, data.bill_payments, today))
    .filter((v) => isOpen(v.status) && v.daysToDue <= 31)
    .sort((a, b) => a.daysToDue - b.daysToDue);
  const total = open.reduce((s, v) => s + v.bill.expected_amount - v.paidAmount, 0);
  return reply(
    open.length ? 'Here are your pending bills:' : 'You have no pending bills in the next 31 days.',
    open.map((v) => ({ label: v.bill.provider, amount: v.bill.expected_amount - v.paidAmount, detail: relativeDue(v.bill.due_date, today) })),
    open.length ? total : null,
    open.length ? 'Total' : null,
    ['Next EMI?', 'Internet bill this year', 'My savings'],
  );
}

function nextEmis(data: AssistantData, today: Date): AssistantReply {
  const next = live(data.loans)
    .filter((l) => l.status !== 'rejected')
    .map((l) => ({ l, due: nextEmiDate(l, today) }))
    .filter((x): x is { l: Loan; due: string } => x.due !== null)
    .sort((a, b) => a.due.localeCompare(b.due));
  if (!next.length) return reply('You have no active loans.', [], null, null, ['Pending bills', 'My savings']);
  const first = next[0];
  return reply(
    `Your next EMI is ${first.l.lender} ${first.l.loan_type} loan, due ${shortDate(first.due)}.`,
    next.map(({ l, due }) => ({ label: `${l.lender} · ${l.loan_type} loan`, amount: l.emi_amount, detail: relativeDue(due, today) })),
    next.reduce((s, x) => s + x.l.emi_amount, 0),
    'Monthly EMIs',
    ['How much EMI did I pay this year?', 'Pending bills', 'My savings'],
  );
}

function subscriptions(data: AssistantData): AssistantReply {
  const subs = live(data.subscriptions).filter((s) => s.active && s.status !== 'rejected');
  const monthly = subs.reduce((s, x) => s + (x.cycle === 'monthly' ? x.amount : x.cycle === 'yearly' ? Math.round(x.amount / 12) : x.cycle === 'quarterly' ? Math.round(x.amount / 3) : x.amount * 4), 0);
  return reply(
    subs.length ? `You have ${plural(subs.length, 'active subscription')}.` : 'You have no active subscriptions in Nexora.',
    subs.map((s) => ({ label: s.service, amount: s.amount, detail: `${s.cycle} · renews ${shortDate(s.next_renewal)}` })),
    subs.length ? monthly : null,
    subs.length ? 'About per month' : null,
    ['Subscriptions paid this year', 'Pending bills', 'Category-wise spending this month'],
  );
}

function policies(data: AssistantData, today: Date): AssistantReply {
  const pols = live(data.insurance_policies)
    .filter((p) => p.status !== 'rejected' && p.renewal_date && daysBetween(today, fromIsoDate(p.renewal_date)) <= 90)
    .sort((a, b) => (a.renewal_date ?? '').localeCompare(b.renewal_date ?? ''));
  return reply(
    pols.length ? 'These policies renew in the next 90 days:' : 'No policy renews in the next 90 days.',
    pols.map((p) => ({ label: `${p.plan_name} · ${p.insurer}`, amount: p.premium, detail: `Renews ${shortDate(p.renewal_date!)}` })),
    null,
    null,
    ['Insurance premium paid this year', 'Pending bills', 'Next EMI?'],
  );
}

// ---------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------
// Cards, trips, messages / OTPs, recent transactions

const sameMonth = (iso: string, d: Date) => {
  const x = new Date(iso);
  return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth();
};

function cardsAnswer(q: string, data: AssistantData, today: Date): AssistantReply {
  if (/\b(cvv|pin|card number|full number|expiry)\b/.test(q)) {
    return reply('For your safety I never show card numbers, CVV, PINs or expiry here. Open the card and tap the eye icon: it asks for your fingerprint or screen lock.', data.bank_accounts
      .filter((a) => (a.account_type === 'credit_card' || a.account_type === 'debit_card') && !a.deleted_at)
      .map((a) => ({ label: `${a.bank_name} ••${a.last4}`, amount: null, detail: a.account_type === 'debit_card' ? 'Debit card' : 'Credit card', link: `/finance/cards/${a.id}` })), null, null, ['My credit cards', 'Card spends this month']);
  }
  const wantDebit = /\bdebit\s+cards?\b/.test(q);
  const wantCredit = /\bcredit\s+cards?\b/.test(q);
  let cards = data.bank_accounts.filter((a) => !a.deleted_at && (a.account_type === 'credit_card' || a.account_type === 'debit_card'));
  if (wantDebit !== wantCredit) cards = cards.filter((a) => a.account_type === (wantDebit ? 'debit_card' : 'credit_card'));
  const named = cards.filter((a) => {
    const tok = a.bank_name.toLowerCase().split(/\s+/)[0];
    return (tok.length >= 3 && new RegExp(`\\b${escapeRe(tok)}\\b`).test(q)) || new RegExp(`\\b${a.last4}\\b`).test(q) || (!!a.nickname && q.includes(a.nickname.toLowerCase().split(' · ')[0]));
  });
  if (named.length) cards = named;
  if (!cards.length) return reply(`You haven't added any ${wantDebit ? 'debit' : wantCredit ? 'credit' : ''} cards yet. Add one from Finance → Cards.`.replace('  ', ' '), [], null, null, ['How much did I spend this month?', 'Pending bills']);
  const live = data.transactions.filter((t) => t.status !== 'rejected' && !t.deleted_at);
  const items = cards.map((c) => {
    const txns = live.filter((t) => t.bank_account_id === c.id);
    const spend = txns.filter((t) => t.direction === 'debit' && sameMonth(t.txn_at, today)).reduce((s, t) => s + t.amount, 0);
    const count = txns.filter((t) => sameMonth(t.txn_at, today)).length;
    const since = new Date(c.created_at).getTime();
    const due = Math.max(0, txns.filter((t) => new Date(t.txn_at).getTime() >= since).reduce((s, t) => s + (t.direction === 'debit' ? t.amount : -t.amount), c.opening_balance));
    const name = `${c.bank_name}${c.nickname ? ' ' + c.nickname.split(' · ')[0] : ''} ••${c.last4}`;
    const detail =
      c.account_type === 'debit_card'
        ? `Debit card · ${count} transaction${count === 1 ? '' : 's'} this month`
        : `Credit card · due (est.) ${formatInr(due)}${c.credit_limit ? ` · available ${formatInr(Math.max(0, c.credit_limit - due))} of ${formatInr(c.credit_limit)}` : ''}`;
    return { label: name, amount: spend, detail, link: `/finance/cards/${c.id}` };
  });
  const total = items.reduce((s, i) => s + (i.amount ?? 0), 0);
  return reply(
    cards.length === 1 ? `Here's your ${cards[0].account_type === 'debit_card' ? 'debit' : 'credit'} card. Amount shown is this month's spend; tap to open it.` : `You have ${plural(cards.length, 'card')}. Amounts are this month's spends; tap a card to open it.`,
    items,
    total,
    'Spent on cards this month',
    ['Credit card spends last month', 'Biggest expenses this month', 'Pending bills'],
  );
}

function tripsAnswer(q: string, data: AssistantData): AssistantReply {
  const td = data.trips;
  if (!td || !td.trips.length) return reply('You have no trips yet. Create one from Finance → Trips to split group expenses.', [], null, null, ['My credit cards', 'Pending bills']);
  const live = td.trips.filter((t) => !t.deleted_at);
  const named = live.filter((t) => {
    const words = t.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !['trip', 'tour', 'the', 'and', 'with'].includes(w));
    return words.some((w) => q.includes(w)) || (!!t.destination && q.includes(t.destination.toLowerCase().split(/[ ,]/)[0]));
  });
  const balancesFor = (trip: Trip) => {
    const members = td.members.filter((m) => m.trip_id === trip.id);
    const expenses = td.expenses.filter((e) => e.trip_id === trip.id);
    const sheet = computeBalances(members.map((m) => m.id), expenses, td.settlements.filter((s) => s.trip_id === trip.id));
    const me = members.find((m) => m.user_id === data.me);
    const name = (id: string) => members.find((m) => m.id === id)?.display_name ?? 'Former member';
    return { members, expenses, sheet, me, name, total: expenses.filter((e) => !e.deleted_at).reduce((s, e) => s + e.amount_base, 0) };
  };
  if (named.length === 1) {
    const t = named[0];
    const b = balancesFor(t);
    const mine = b.me ? b.sheet.members.find((x) => x.memberId === b.me!.id) : undefined;
    const sugg = suggestSettlements(b.sheet.members, b.members.map((m) => m.id));
    const wantsSettle = /\b(owe|owes|settle|pay back|who pays|balance|pending)\b/.test(q);
    const items = wantsSettle
      ? sugg.map((s) => ({ label: `${b.name(s.from)} pays ${b.name(s.to)}`, amount: s.amount, detail: 'Suggested to settle up (not paid yet)', link: `/trips/${t.id}/settle` }))
      : b.sheet.members.map((m) => ({ label: b.name(m.memberId), amount: Math.abs(m.net), detail: `${m.net > 0 ? 'gets back' : m.net < 0 ? 'owes' : 'settled'} · paid ${formatMoney(m.paid, t.base_currency)}, share ${formatMoney(m.share, t.base_currency)}`, link: `/trips/${t.id}/members/${m.memberId}` }));
    const myLine = mine ? ` You paid ${formatMoney(mine.paid, t.base_currency)} and your share is ${formatMoney(mine.share, t.base_currency)}: ${mine.net > 0 ? `you get back ${formatMoney(mine.net, t.base_currency)}` : mine.net < 0 ? `you owe ${formatMoney(-mine.net, t.base_currency)}` : 'you are settled'}.` : '';
    return reply(
      `${t.name}: ${formatMoney(b.total, t.base_currency)} spent across ${plural(b.expenses.filter((e) => !e.deleted_at).length, 'expense')} by ${plural(b.members.filter((m) => m.status !== 'removed').length, 'person', 'people')}.${myLine}${wantsSettle ? (sugg.length ? ' To settle up:' : ' Everyone is settled.') : ''}`,
      items.length ? items : [{ label: 'Open trip', amount: null, detail: 'See expenses and balances', link: `/trips/${t.id}` }],
      wantsSettle ? null : b.total,
      wantsSettle ? null : 'Total trip spend',
      [`Who owes whom in ${t.name}?`, 'My trips', 'Pending bills'],
    );
  }
  const items = live.map((t) => {
    const b = balancesFor(t);
    const mine = b.me ? b.sheet.members.find((x) => x.memberId === b.me!.id) : undefined;
    const net = mine?.net ?? 0;
    return { label: t.name, amount: b.total, detail: `${t.destination ? t.destination + ' · ' : ''}${net > 0 ? `you get back ${formatMoney(net, t.base_currency)}` : net < 0 ? `you owe ${formatMoney(-net, t.base_currency)}` : 'you are settled'}`, link: `/trips/${t.id}` };
  });
  return reply(`You have ${plural(live.length, 'trip')}. Amounts are total trip spends; tap a trip to open it.`, items, null, null, live.slice(0, 2).map((t) => `Who owes whom in ${t.name}?`).concat('My credit cards'));
}

function otpAnswer(data: AssistantData, today: Date): AssistantReply {
  const codes = (data.otp_codes ?? []).filter((o) => !o.deleted_at && new Date(o.expires_at) > today).sort((a, b) => b.received_at.localeCompare(a.received_at)).slice(0, 5);
  if (!codes.length) return reply('No OTPs received in the last 48 hours.', [], null, null, ['Messages today', 'Recent transactions']);
  return reply('Your latest OTPs (kept for 48 hours, never sent to AI):', codes.map((o) => ({ label: `${o.sender}: ${o.code}`, amount: null, detail: `received ${shortDate(o.received_at)} ${new Date(o.received_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`, link: '/messages/otp' })), null, null, ['Messages today', 'Recent transactions']);
}

function messagesAnswer(q: string, data: AssistantData, today: Date): AssistantReply {
  const period = parsePeriod(q, today);
  const kw = q.match(/\b(?:from|by|sender)\s+([a-z0-9][a-z0-9 &.-]{1,30}?)(?=\s+(?:in|this|last|today|yesterday|on|about|for)\b|[?.!,]|$)/)?.[1]?.trim()
    ?? q.match(/\b(?:about|for|on|regarding|with|containing|mentioning)\s+([a-z0-9][a-z0-9 &.-]{1,30}?)(?=\s+(?:in|this|last|today|yesterday|from)\b|[?.!,]|$)/)?.[1]?.trim()
    ?? null;
  const topic = kw && !/^(sms|messages?|alerts?|emails?|today|yesterday|me|my)$/.test(kw) ? kw : null;
  const channel = /\bemails?\b/.test(q) ? 'email' : /\bsms\b/.test(q) ? 'sms' : null;
  const list = data.messages
    .filter((m) => !m.deleted_at && !m.is_archived && m.category !== 'otp')
    .filter((m) => !channel || m.channel === channel)
    .filter((m) => !period || (new Date(m.received_at) >= period.from && new Date(m.received_at) <= period.to))
    .filter((m) => !topic || `${m.sender} ${m.subject} ${m.snippet}`.toLowerCase().includes(topic))
    .sort((a, b) => b.received_at.localeCompare(a.received_at));
  const what = `${channel === 'email' ? 'emails' : channel === 'sms' ? 'SMS' : 'messages'}${topic ? ` about "${topic}"` : ''} ${period?.label ?? ''}`.trim();
  if (!list.length) return reply(`I couldn't find any ${what}.`, [], null, null, ['Latest OTP', 'Messages today', 'Recent transactions']);
  return reply(
    `Found ${plural(list.length, 'message')}${list.length > 10 ? ' (showing the latest 10)' : ''}: ${what}. Tap one to read it.`,
    list.slice(0, 10).map((m) => {
      const p = parseBankAlert(m.snippet);
      return { label: m.subject || m.snippet.slice(0, 60), amount: p ? p.amount : null, detail: `${m.sender} · ${m.channel.toUpperCase()} · ${shortDate(m.received_at)} ${new Date(m.received_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`, link: `/messages/${m.id}` };
    }),
    null,
    null,
    ['Latest OTP', 'Recent transactions', 'Category-wise spending this month'],
  );
}

function recentTransactions(data: AssistantData): AssistantReply {
  const accounts = new Map(data.bank_accounts.map((a) => [a.id, a]));
  const messages = new Map(data.messages.map((m) => [m.id, m]));
  const list = data.transactions.filter((t) => t.status !== 'rejected' && !t.deleted_at).sort((a, b) => b.txn_at.localeCompare(a.txn_at)).slice(0, 10);
  if (!list.length) return reply('No transactions yet.', [], null, null, DEFAULT_SUGGESTIONS.slice(0, 3));
  return reply(
    'Your latest transactions:',
    list.map((t) => {
      const acc = t.bank_account_id ? accounts.get(t.bank_account_id) : undefined;
      const d = describeTransaction(t, t.source_message_id ? (messages.get(t.source_message_id) ?? null) : null, acc ?? null);
      return { label: d.label, amount: t.direction === 'credit' ? t.amount : t.amount, detail: `${t.direction === 'credit' ? 'in' : 'out'} · ${shortDate(t.txn_at)} · ${acc ? `${acc.bank_name} ••${acc.last4}` : 'Cash / other'}${t.status === 'suggested' ? ' · to review' : ''}`, link: `/finance/transactions/${t.id}` };
    }),
    null,
    null,
    ['Category-wise spending this month', 'My credit cards', 'Latest OTP'],
  );
}

export function answerQuestion(question: string, data: AssistantData, today: Date = new Date()): LocalAnswer {
  const q = question.toLowerCase().trim();
  const asksPaid = /\b(how much|paid|spent|spend|did i|have i|total (?:paid|spent)|received|credited|debited|history)\b/.test(q);
  const period = parsePeriod(q, today);

  // Records the app holds besides money totals: OTPs, messages, trips, cards, latest transactions.
  if (/\botps?\b|one[- ]time password|verification code/.test(q)) return { reply: otpAnswer(data, today), understood: true };
  if (/\b(sms|messages?|emails?|inbox|alerts?)\b/.test(q) && !asksPaid) return { reply: messagesAnswer(q, data, today), understood: true };
  if (/\btrips?\b|\bsettle ?up\b|\bwho owes\b/.test(q) || (data.trips?.trips ?? []).some((t) => q.includes(t.name.toLowerCase()))) return { reply: tripsAnswer(q, data), understood: true };
  if (/\b(cards?|card limit|available limit|cvv)\b/.test(q) && !(asksPaid && period)) return { reply: cardsAnswer(q, data, today), understood: true };
  if (/\b(recent|latest|last)\s+(transactions?|payments?|debits?|credits?)\b|\bshow (?:my )?transactions\b/.test(q) && !period) return { reply: recentTransactions(data), understood: true };

  if (/\b(pending|upcoming|unpaid|overdue|due)\b/.test(q) && !/\bemi|loan/.test(q) && !(asksPaid && period)) return { reply: pendingBills(data, today), understood: true };
  if (/\b(emi|emis|loan|loans)\b/.test(q) && !asksPaid && !period) return { reply: nextEmis(data, today), understood: true };
  if (/\bsubscri/.test(q) && !asksPaid && !period) return { reply: subscriptions(data), understood: true };
  if (/\b(polic(y|ies)|insurance|expir\w*|renew\w*)\b/.test(q) && !asksPaid && !period) return { reply: policies(data, today), understood: true };

  const query = parseQuery(q, data, today);
  const understood =
    query.topics.length > 0 ||
    query.categoryIds.size > 0 ||
    !!query.keyword ||
    query.accountIds.size > 0 ||
    !!query.channel ||
    !!query.group ||
    query.biggest ||
    !!query.period ||
    !!query.direction ||
    /\b(sav(e|ed|ing|ings)|summary|overview|balance)\b/.test(q);

  if (!understood) {
    return {
      understood: false,
      reply: reply(
        'I can answer questions about your spending, income, bills, EMIs, subscriptions and policies for any period, and find anything in the app by name or date: Calendar events and birthdays, chits, lending, warranties, documents and notes. For example: "How much did I pay for internet this year?", "When is Ravi\'s birthday?" or "What\'s on this week?".',
        [],
        null,
        null,
        DEFAULT_SUGGESTIONS,
      ),
    };
  }
  return { reply: answerQuery(query, data, today), understood: true };
}
