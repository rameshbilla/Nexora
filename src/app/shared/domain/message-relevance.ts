import { Message, MessageCategorySlug } from '../models/domain';

/** Categories that are about money, accounts or due dates. */
const MONEY_CATEGORIES: ReadonlySet<MessageCategorySlug> = new Set(['important', 'otp', 'banking', 'transactions', 'income', 'expenses', 'bills', 'refunds', 'insurance', 'loans', 'subscriptions']);

/** A transaction, balance, statement, due date or account change. */
const MONEY_SIGNAL =
  /\b(debited|credited|spent|withdrawn|deposited|received|paid|payment|refund(?:ed)?|reversed|transferred|txn|transaction|upi|neft|imps|rtgs|a\/c|acct|account|balance|avl\.? bal|statement|due|overdue|emi|instal(?:l)?ment|premium|renewal|bill|invoice|autopay|mandate|e-?mandate|kyc|card|cheque|loan|policy|reminder|otp|one[- ]time password|verification code)\b/i;

/** Marketing language, when no real transaction / due date is mentioned. */
const PROMO =
  /\b(offer|offers|pre-?approved|eligible for|apply now|get up to|upto|flat \d+%|\d+% off|cashback up to|discount|sale|deal|win|lucky|congratulations|limited period|hurry|shop now|click here|download the app|t&c|tnc|voucher|coupon|reward points? worth|instant loan|loan up to|credit limit increase offer)\b/i;
const REAL_EVENT = /\b(debited|credited|spent|withdrawn|refund(?:ed)?|reversed|transferred|due|overdue|expir(?:es|ed|y)|statement|txn|otp|auto-?debit)\b/i;

/**
 * Whether a message belongs in the Messages screen: transactions, reminders and account
 * updates only. Promotions, spam and personal / shopping chatter are left out.
 */
export function isMoneyMessage(m: Pick<Message, 'category' | 'subject' | 'snippet' | 'category_source'>): boolean {
  if (m.category === 'spam') return false;
  // SMS / mail from people: shown in the Personal group, not among money messages.
  if (m.category === 'personal' && m.category_source !== 'user') return false;
  // Moved into a category by the user: always respect that choice.
  if (m.category_source === 'user') return true;
  if (m.category === 'otp') return true;
  const text = `${m.subject} ${m.snippet}`;
  if (PROMO.test(text) && !REAL_EVENT.test(text)) return false;
  if (MONEY_CATEGORIES.has(m.category)) return true;
  return MONEY_SIGNAL.test(text) && REAL_EVENT.test(text);
}
