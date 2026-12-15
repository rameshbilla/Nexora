/**
 * Human labels for transactions ("Debited to Swiggy", "Credited from Amit Kumar") and the bank
 * an alert came from (shown as a coloured bank badge). Pure: uses the transaction, the linked
 * account and the original SMS / email preview.
 */
import { BankAccount, Message, Transaction } from '../models/domain';
import { parseBankAlert } from './bank-alert-parser';

export interface BankBrand {
  key: string;
  name: string;
  /** Short text shown on the badge. */
  short: string;
  bg: string;
  fg: string;
}

/** Name / SMS sender-id patterns for banks, cards and wallets common in India. Colours approximate each brand. */
const BRANDS: Array<BankBrand & { re: RegExp }> = [
  { key: 'sbicard', name: 'SBI Card', short: 'SBI', bg: '#1a3f8f', fg: '#ffffff', re: /\bsbi\s*card\b|\bsbicrd\b|\bsbicrd/i },
  { key: 'hdfc', name: 'HDFC Bank', short: 'HDFC', bg: '#004c8f', fg: '#ffffff', re: /\bhdfc\b|hdfcbk|hdfcbank/i },
  { key: 'sbi', name: 'State Bank of India', short: 'SBI', bg: '#22409a', fg: '#ffffff', re: /\bsbi\b|state bank of india|sbiinb|sbiupi|sbmsms|\bsbipsg\b|atmsbi|cbssbi/i },
  { key: 'icici', name: 'ICICI Bank', short: 'ICICI', bg: '#ae282e', fg: '#ffffff', re: /\bicici\b|icicib|icicibank/i },
  { key: 'axis', name: 'Axis Bank', short: 'AXIS', bg: '#97144d', fg: '#ffffff', re: /\baxis\b|axisbk|axisbank/i },
  { key: 'kotak', name: 'Kotak Mahindra Bank', short: 'KOTAK', bg: '#ed1c24', fg: '#ffffff', re: /\bkotak\b|kotakb|kmbl/i },
  { key: 'pnb', name: 'Punjab National Bank', short: 'PNB', bg: '#a20a3a', fg: '#ffd200', re: /\bpnb\b|punjab national|pnbsms/i },
  { key: 'bob', name: 'Bank of Baroda', short: 'BOB', bg: '#f15a29', fg: '#ffffff', re: /\bbob\b|bank of baroda|bobtxn|bobsms|baroda/i },
  { key: 'canara', name: 'Canara Bank', short: 'CANARA', bg: '#0091d5', fg: '#ffd200', re: /\bcanara\b|canbnk/i },
  { key: 'union', name: 'Union Bank of India', short: 'UNION', bg: '#e31e24', fg: '#ffffff', re: /\bunion bank\b|unionb|ubinb/i },
  { key: 'idfc', name: 'IDFC FIRST Bank', short: 'IDFC', bg: '#9c1d26', fg: '#ffffff', re: /\bidfc\b|idfcfb/i },
  { key: 'yes', name: 'Yes Bank', short: 'YES', bg: '#00518f', fg: '#ffffff', re: /\byes bank\b|yesbnk|yesbank/i },
  { key: 'indusind', name: 'IndusInd Bank', short: 'INDUS', bg: '#98272a', fg: '#ffffff', re: /\bindusind\b|indusb/i },
  { key: 'equitas', name: 'Equitas Small Finance Bank', short: 'EQUITAS', bg: '#e8742c', fg: '#ffffff', re: /\bequitas\b|equtas|eqitas|esfbnk/i },
  { key: 'au', name: 'AU Small Finance Bank', short: 'AU', bg: '#6d2077', fg: '#ffffff', re: /\bau (?:small finance )?bank\b|aubank|\bau\s+(?:credit\s+card|sfb)\b|ausfb/i },
  { key: 'federal', name: 'Federal Bank', short: 'FED', bg: '#003b73', fg: '#ffd200', re: /\bfederal bank\b|fedbnk/i },
  { key: 'idbi', name: 'IDBI Bank', short: 'IDBI', bg: '#00836c', fg: '#ffffff', re: /\bidbi\b|idbibk/i },
  { key: 'boi', name: 'Bank of India', short: 'BOI', bg: '#f58220', fg: '#ffffff', re: /\bbank of india\b|boiind|\bboi\b/i },
  { key: 'indian', name: 'Indian Bank', short: 'INDIAN', bg: '#1f4e9a', fg: '#ffffff', re: /\bindian bank\b|indbnk/i },
  { key: 'central', name: 'Central Bank of India', short: 'CBI', bg: '#e2231a', fg: '#ffffff', re: /\bcentral bank\b|cbibnk/i },
  { key: 'rbl', name: 'RBL Bank', short: 'RBL', bg: '#21409a', fg: '#ffffff', re: /\brbl\b|rblbnk/i },
  { key: 'bandhan', name: 'Bandhan Bank', short: 'BANDHAN', bg: '#e2231a', fg: '#ffffff', re: /\bbandhan\b|bandhn/i },
  { key: 'hsbc', name: 'HSBC', short: 'HSBC', bg: '#db0011', fg: '#ffffff', re: /\bhsbc\b|hsbcin/i },
  { key: 'sc', name: 'Standard Chartered', short: 'SC', bg: '#0473ea', fg: '#ffffff', re: /standard chartered|\bscbank\b|scbnk/i },
  { key: 'citi', name: 'Citi', short: 'CITI', bg: '#056dae', fg: '#ffffff', re: /\bciti(?:bank)?\b|citibk/i },
  { key: 'amex', name: 'American Express', short: 'AMEX', bg: '#2e77bc', fg: '#ffffff', re: /\bamex\b|american express/i },
  { key: 'paytm', name: 'Paytm', short: 'PAYTM', bg: '#00baf2', fg: '#002e6e', re: /\bpaytm\b|paytmb/i },
  { key: 'phonepe', name: 'PhonePe', short: 'PE', bg: '#5f259f', fg: '#ffffff', re: /\bphonepe\b|phonpe/i },
  { key: 'airtel', name: 'Airtel Payments Bank', short: 'AIRTEL', bg: '#e40000', fg: '#ffffff', re: /airtel payments|airbnk|airtlb/i },
  { key: 'slice', name: 'slice', short: 'SLICE', bg: '#5a2d82', fg: '#ffffff', re: /\bslice\b|slceit|sliceit|slicep/i },
  { key: 'onecard', name: 'OneCard', short: 'ONE', bg: '#111111', fg: '#ffffff', re: /\bone\s?card\b|onecrd/i },
  { key: 'uni', name: 'Uni Cards', short: 'UNI', bg: '#0b0b0b', fg: '#f5d547', re: /\buni\s+(?:card|pay)\b|unicrd/i },
  { key: 'jio', name: 'Jio Payments Bank', short: 'JIO', bg: '#0a2885', fg: '#ffffff', re: /jio payments|jiopbs/i },
];

/** Finds the bank / card issuer mentioned in the text (sender id, bank name, card name). */
export function detectBank(...texts: Array<string | null | undefined>): BankBrand | null {
  for (const t of texts) {
    if (!t) continue;
    const hit = BRANDS.find((b) => b.re.test(t));
    if (hit) {
      const { re: _re, ...brand } = hit;
      return brand;
    }
  }
  return null;
}

/** Payee names that say nothing about who the other party is. */
const GENERIC = /^(?:credit|debit|cr|dr|shared bank alert|bank alert|alert|upi|neft|imps|rtgs|transfer|payment|txn|transaction|na|n\/a|unknown|others?|-)$/i;

const OTHER_ACCOUNT_DEBIT = /\b(?:credited\s+to|to|trf\s+to|transferred\s+to)\s+(?:a\/c|ac|acct|account)\s*(?:no\.?)?\s*[x*.\s]*(\d{3,6})\b/i;
const OTHER_ACCOUNT_CREDIT = /\b(?:from|by|debited\s+from|trf\s+from)\s+(?:a\/c|ac|acct|account)\s*(?:no\.?)?\s*[x*.\s]*(\d{3,6})\b/i;
const TRF_NAME = /\b(?:trf|transfer(?:red)?|sent|paid)\s+(?:to|from)\s+([A-Za-z][A-Za-z0-9 .&'-]{1,40}?)(?=\s+(?:ref(?:no)?|refno|on|via|upi|imps|neft|utr|avl|bal|if|not|\(|\.|,|$))/i;
const NAME_AFTER = /\b(?:from|by)\s+([A-Z][A-Za-z.&' -]{2,40}?)(?=\s+(?:on|via|ref|upi|imps|neft|utr|avl|bal|\(|\.|,|$))/;
const VPA = /\b([a-z0-9._-]{2,}@[a-z][a-z0-9]{1,})\b/i;
/** Where a name ends: "On 02/12", "Ref", "via IMPS", "(UPI…", ".", end of text. Any letter case. */
const NAME_END = String.raw`(?=\s+(?:on|via|ref|refno|upi|imps|neft|rtgs|utr|avl|bal|for|dated|at|not|info)\b|\s*[(.,;:]|\s*$)`;
/** "To Susmitha Billa On …", "to RAMESH KUMAR via IMPS" (debits). */
const PARTY_TO = new RegExp(String.raw`\bto\s+(?:vpa\s+)?([A-Za-z][A-Za-z.&' ]{1,40}?)` + NAME_END, 'gi');
/** "from Susmitha Billa (UPI…", "by SUSMITHA BILLA Ref …" (credits). */
const PARTY_FROM = new RegExp(String.raw`\b(?:from|by)\s+(?:vpa\s+)?([A-Za-z][A-Za-z.&' ]{1,40}?)` + NAME_END, 'gi');
/** Captures that are the user's own side or bank words, never a payee. */
const NOT_A_NAME = /^(?:a\/?c|ac|acct|account|your|you|self|own|bank|[a-z]+ bank|card|credit card|debit card|upi|vpa|beneficiary|merchant|mobile|wallet|the|sms|block|call)\b/i;

/** First "to <Name>" (debit) or "from / by <Name>" (credit) that is a real name. */
function namedParty(text: string, direction: Transaction['direction']): string | null {
  const re = direction === 'debit' ? PARTY_TO : PARTY_FROM;
  re.lastIndex = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const name = m[1].trim();
    if (name.length >= 2 && !NOT_A_NAME.test(name) && !GENERIC.test(name)) return name;
  }
  return null;
}

function tidy(name: string): string {
  const n = name.replace(/\s+/g, ' ').trim().replace(/[.,;:-]+$/, '');
  // "SURESH STORES" → "Suresh Stores"; keep UPI ids and short codes as they are.
  return n.includes('@') || n.length <= 4 ? n : n.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** Who the money went to (debit) or came from (credit), or null when the alert does not say. */
export function counterpartyOf(t: Transaction, message: Pick<Message, 'snippet' | 'subject'> | null, ownLast4: string | null = null): string | null {
  const own = (t.counterparty ?? '').trim();
  if (own && !GENERIC.test(own) && !/\balert\b/i.test(own)) return tidy(own);
  const text = message ? `${message.subject ?? ''} ${message.snippet}` : `${t.description ?? ''}`;
  if (!text.trim()) return null;
  const parsed = message ? parseBankAlert(message.snippet) : null;
  if (parsed?.counterparty && !GENERIC.test(parsed.counterparty)) return tidy(parsed.counterparty);
  const vpa = VPA.exec(text)?.[1];
  if (vpa && !/^(?:x+|\d+)@/i.test(vpa)) return vpa.toLowerCase();
  const named = TRF_NAME.exec(text)?.[1] ?? (t.direction === 'credit' ? NAME_AFTER.exec(text)?.[1] : null);
  if (named && !/^(?:a\/c|ac|account|your|you)\b/i.test(named)) return tidy(named);
  // Names are read from the bank's own message only (a note the user typed is not a payee).
  const party = message ? namedParty(text, t.direction) : null;
  if (party) return tidy(party);
  const acc = (t.direction === 'debit' ? OTHER_ACCOUNT_DEBIT : OTHER_ACCOUNT_CREDIT).exec(text)?.[1];
  if (acc && acc !== ownLast4) return `A/c ••${acc.slice(-4)}`;
  return null;
}

export interface TxnDescription {
  /** "Debited to Swiggy", "Credited from Amit Kumar". */
  label: string;
  /** The other party alone (or null when unknown). */
  party: string | null;
  /** Bank / card the alert is about (the user's side), for the badge. */
  bank: BankBrand | null;
}

export function describeTransaction(t: Transaction, message: Message | null, account: BankAccount | null): TxnDescription {
  const bank = detectBank(account?.bank_name, message?.sender, t.description, message?.subject, message?.snippet);
  if (t.channel === 'atm' && t.direction === 'debit') return { label: 'Cash withdrawn at ATM', party: 'ATM', bank };
  const party = counterpartyOf(t, message, account?.last4 ?? null);
  if (t.is_self_transfer) {
    return { label: t.direction === 'debit' ? `Transferred to ${party ?? 'your account'}` : `Transferred from ${party ?? 'your account'}`, party, bank };
  }
  const who = party ?? 'Other';
  return { label: t.direction === 'debit' ? `Debited to ${who}` : `Credited from ${who}`, party, bank };
}

/**
 * Headline for a bank alert message: "Debited to Ramesh", "Credited from Susmitha".
 * Null when the message is not a debit / credit alert or does not name the other party.
 */
export function messageHeadline(message: Pick<Message, 'snippet' | 'subject'>): string | null {
  const parsed = parseBankAlert(message.snippet);
  if (!parsed) return null;
  const party = counterpartyOf({ counterparty: parsed.counterparty, description: null, direction: parsed.direction } as unknown as Transaction, message);
  if (!party) return null;
  return parsed.direction === 'debit' ? `Debited to ${party}` : `Credited from ${party}`;
}
