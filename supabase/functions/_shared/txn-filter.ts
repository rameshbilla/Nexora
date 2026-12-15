// SERVER COPY of src/app/shared/domain/txn-filter.ts (Deno cannot import from src/). Keep both in sync;
// a unit test (txn-filter.spec.ts) fails if they differ.
/**
 * Decides whether a bank SMS / email describes money that ACTUALLY moved in or out of the
 * user's account. Many messages mention an amount and words like "received" or "debit" but
 * are not transactions: IPO/ASBA mandate requests ("accept to block Rs 13,428"), collect
 * requests, amounts blocked or released, future debits, failed payments, bills and dues,
 * offers. Those must never be counted as income or expense.
 *
 * Mirrored for the server in supabase/functions/_shared/txn-filter.ts: keep both in sync.
 */

/** Wording that proves money moved ("Rs 500 debited from", "credited to your a/c", "Sent Rs 500"). */
const EXECUTED =
  /\b(?<!will be |to be |shall be |would be |be )(?:debited|credited|deducted|withdrawn|spent)\b|\b(?:sent|received|paid|transferred)\s*[-:]?\s*(?:rs\.?|inr|₹)|\b(?:atm\s+)?withdrawal\s+of\s+(?:rs\.?|inr|₹)|(?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?\s+(?:has\s+been\s+|was\s+|is\s+)?(?:sent|received|paid|transferred)\s+(?:to|from|in|into|by)\b/i;

/** Always not a transaction, whatever else the message says. */
const ALWAYS_NOT: Array<[RegExp, string]> = [
  // Requests that need the user's action: UPI collect / mandate / payment requests.
  [
    /\b(?:collect|payment|money|pay|mandate|autopay|e-?mandate|upi)\s+request\b|\bhas\s+requested\b|\bis\s+requesting\b|\brequested\s+(?:you|for|rs\.?|inr|₹|money|payment|an?\s+amount)\b|\brequest\s+(?:for|of)\s+(?:rs\.?|inr|₹)/i,
    'payment or mandate request',
  ],
  [
    /\b(?:to|please|kindly|tap to|click to|click here to)\s+(?:accept|approve|authori[sz]e|decline)\b|\b(?:accept|approve|authori[sz]e)\s+(?:the\s+|this\s+)?(?:mandate|request|payment|block)|\bpending\s+(?:for\s+)?(?:your\s+)?(?:approval|authori[sz]ation|action)|\bawaiting\s+(?:your\s+)?(?:approval|authori[sz]ation)|\baction\s+required\b/i,
    'needs your approval',
  ],
  // Amounts only blocked / put on hold (IPO ASBA, hotel holds) or released later.
  [
    /\b(?:un)?blocked\b|\bblock(?:ing)?\s+(?:of\s+)?(?:funds?|amount|rs\.?|inr|₹)|\blien\b|\bon\s+hold\b|\bhold\s+(?:of|for)\s+(?:rs\.?|inr|₹)|\b(?:funds?|amount)\s+(?:has\s+been\s+|is\s+|was\s+)?released\b/i,
    'amount blocked or released, not moved',
  ],
  // Future movement.
  [
    /\b(?:will|shall|would|is\s+going\s+to)\s+be\s+(?:auto[-\s]?)?(?:debited|credited|deducted|charged|blocked|paid|processed)\b|\bto\s+be\s+(?:debited|credited|deducted|charged)\b|\bscheduled\s+(?:for|on)\b|\bupcoming\s+(?:debit|payment|emi|sip)\b|\brefund\s+(?:of\s+(?:rs\.?|inr|₹)?\s*[\d,.]+\s+)?(?:has\s+been\s+|is\s+)?initiated\b|\bwill\s+(?:reflect|be\s+reflected)\b/i,
    'future debit or credit',
  ],
  // Payment towards the user's own credit card: the bank account debit is the real transaction.
  [
    /\b(?:payment|amount)\s+(?:of\s+)?(?:rs\.?|inr|₹)?\s*[\d,.]*\s*(?:has\s+been\s+|is\s+|was\s+)?received\s+(?:towards|for|on|against)\s+(?:your\s+)?(?:\w+\s+){0,3}(?:credit\s+)?card\b|\bthank\s+you\s+for\s+(?:the\s+|your\s+)?payment\s+(?:of\s+(?:rs\.?|inr|₹)?\s*[\d,.]+\s+)?(?:towards|for|on)\s+(?:your\s+)?(?:\w+\s+){0,3}(?:credit\s+)?card/i,
    'credit card bill payment acknowledgement',
  ],
  // Applications / bids / orders acknowledged (IPO bids, SIP orders), not money movement.
  [
    /\b(?:bid|application|order|request|registration)\s+(?:for|of)\b.{0,60}\b(?:has\s+been\s+|is\s+)?(?:received|placed|submitted|accepted|registered)\b|\b(?:has\s+been|is|was)\s+(?:successfully\s+)?(?:registered|submitted|placed)\b/i,
    'application or order acknowledgement',
  ],
];

/** Payment did not go through. A refund/reversal of such a payment IS a credit. */
const FAILED = /\b(?:failed|declined|unsuccessful|could\s+not\s+be\s+(?:processed|completed)|not\s+(?:processed|successful)|insufficient\s+(?:funds|balance))\b/i;
// Only a refund that HAS happened: "refund ... credited", "reversed to your a/c". Not "will be reversed".
const REFUND = /\b(?:refund|reversal)\b.{0,80}?\b(?<!will be |be )(?:credited|processed)\b|\bcredited\s+back\b|\b(?<!will be |be |to be )(?:refunded|reversed)\s+(?:to|in|into)\s+your\b/i;

/** IPO / ASBA / mandate / autopay setup messages: not money movement unless money was actually debited. */
const MANDATE = /\b(?:ipo|asba|mandate|e-?mandate|autopay|auto[-\s]pay|standing\s+instruction|nach|e-?nach|si\s+(?:registration|setup))\b/i;
const DEBITED = /\b(?<!will be |to be |shall be |would be |be )(?:debited|deducted)\b/i;

/** Reminders, statements, offers and balance updates: ignored unless the message also says money moved. */
const UNLESS_EXECUTED: Array<[RegExp, string]> = [
  [
    /\b(?:is|are|was)\s+due\b|\bdue\s+(?:on|date|by|today|tomorrow)\b|\b(?:total|min(?:imum)?|amount)\s+(?:amt\s+|amount\s+)?due\b|\boverdue\b|\bpay\s+(?:now|by|before)\b|\bbill\s+(?:of|for)\b.{0,40}\b(?:generated|is)\b|\bstatement\b/i,
    'bill, due or statement',
  ],
  [/\b(?:offer|cashback\s+(?:up\s*to|of\s+up)|pre-?approved|eligible\s+for|apply\s+now|avail\s|get\s+up\s*to|win\s|limit\s+(?:of|up\s*to)|loan\s+(?:of|up\s*to)|voucher|coupon|discount)\b/i, 'offer or promotion'],
  [/\bavailable\s+balance\b|\bavl\.?\s*bal\b|\bbalance\s+(?:in|of|is)\b/i, 'balance information'],
];

/** Debit wording a BANK alert uses. Merchant / card confirmations without it repeat a debit already reported. */
const BANK_DEBIT = /\b(?<!will be |to be |be )(?:debited|deducted|spent|withdrawn)\b/i;

/** Credit-card bill payment credited / posted to the card: a transfer between the user's own accounts, not income. */
const CARD_PAYMENT_CREDIT = new RegExp(
  [
    String.raw`\b(?:payment|paid|bill)\b.{0,80}?\b(?:credited|received|posted|reali[sz]ed|processed|applied)\b.{0,60}?\b(?:credit\s+)?(?<!debit\s)\w*card\b`,
    String.raw`\b(?<!debit\s)\w*card\b.{0,60}?\b(?:payment|paid)\b.{0,60}?\b(?:credited|received|posted|reali[sz]ed|processed|applied)\b`,
    String.raw`\b(?:credited|posted)\s+to\s+(?:your\s+)?(?:\w+\s+){0,3}(?:credit\s+card|onecard)\b`,
    // "INR 5,000 credited to Card XX1234", "Rs 5000 received in your Credit Card a/c", "Credit of Rs 5,000 received on your OneCard".
    String.raw`\b(?:credited|received)\s+(?:on|to|in|into|towards)\s+(?:your\s+)?(?:\w+\s+){0,3}(?<!debit\s)\w*card\b`,
    // "Your AU Credit Card XX1234 has been credited with INR 5,000".
    String.raw`\b(?<!debit\s)\w*card\b.{0,40}?\b(?:has\s+been\s+|is\s+|was\s+)?credited\s+with\b`,
    // slice / BNPL style: "Payment of Rs 5,000 received for your slice bill", "received Rs 5,000 towards your repayment".
    String.raw`\b(?:payment|repayment)\b.{0,60}?\b(?:received|credited)\s+(?:for|towards|against)\s+(?:your\s+)?(?:\w+\s+){0,2}(?:bill|repayment|dues?|outstanding)\b`,
    String.raw`\b(?:received|credited)\b.{0,40}?\btowards\s+(?:your\s+)?(?:\w+\s+){0,2}(?:repayment|bill|dues?|outstanding)\b`,
    // "Your payment of Rs 5,000 towards Credit Card XX1234 has been processed".
    String.raw`\bpayment\s+of\s+(?:rs\.?|inr|₹)\s*[\d,.]+\s+(?:towards|to|for)\s+(?:your\s+)?(?:\w+\s+){0,3}credit\s+card\b`,
  ].join('|'),
  'i',
);
const CARD_REFUND = /\b(?:refund|reversal|reversed|cash\s*back|chargeback)\b/i;

/** "Payment successful", "We have received your payment": confirmations from merchants, billers and apps. */
const CONFIRMATION =
  /\b(?:payment|transaction|recharge)\s+(?:of\s+(?:rs\.?|inr|₹)?\s*[\d,.]+\s+)?(?:(?:to|for|towards)\s+[\w .&'-]{1,40}?\s+)?(?:is\s+|was\s+|has\s+been\s+)?(?:successful(?:ly\s+(?:completed|done|processed|made))?|completed\s+successfully|confirmed)\b|\b(?:we\s+have\s+|has\s+been\s+)received\s+(?:your|the)\s+payment\b|\bthank\s+you\s+for\s+(?:your|the)\s+payment\b|\bpayment\s+(?:received|confirmation)\b/i;

/** Money moved into the user's own wallet: a transfer, not income. */
const WALLET_TOPUP = /\b(?:added|loaded|topped\s+up|top-?up(?:\s+of)?)\b.{0,40}?\b(?:to|in|into)\s+(?:your\s+)?(?:\w+\s+){0,2}(?:wallet|balance)\b|\bwallet\s+(?:top-?up|recharge|load)\b/i;

/** The user's own card / account named with its last digits ("card ending 1234", "A/c XX4521"). */
const OWN_ACCOUNT = /\b(?:a\/c|acct|account|\w*card)\s*(?:no\.?\s*)?(?:ending\s*(?:with\s*)?)?[x*•.\s]*\d{4}\b/i;
/**
 * Card / account activity worded without "debited": "INR 649 charged on Axis Bank Card XX1234",
 * "Transaction of Rs 649 on your SBI Card ending 1234 at NETFLIX has been successfully processed",
 * "Standing Instruction for Rs 649 executed on card XX1234", "Rs 649 used for NETFLIX on card".
 */
const CARD_ACTIVITY =
  /\bcharged\b|\bused\s+(?:for|at|on)\b|\b(?:has\s+been|was|is)\s+(?:successfully\s+)?(?:processed|executed|completed)\b|\bsuccessfully\s+(?:processed|executed|completed|debited|paid)\b|\bexecuted\b/i;

/**
 * Card spends worded as a "transaction" on the card, often without the card's digits:
 * "Your slice card was used for a transaction of Rs 349", "a transaction of INR 2,000 has been
 * made on your AU Credit Card", "Rs 1,250 txn on your Kotak Credit Card", "You have done a
 * transaction of INR 500 on your RBL credit card".
 */
const TXN_MADE =
  /\bused\s+for\s+(?:a\s+|an\s+)?(?:transaction|txn|purchase|payment)\b|\b(?:transaction|txn|purchase)\s+of\s+(?:rs\.?|inr|₹)\s*[\d,.]+\s+(?:has\s+been\s+|was\s+|is\s+)?(?:made|done|performed)\b|\b(?:rs\.?|inr|₹)\s*[\d,.]+\s+(?:txn|transaction|purchase)\s+(?:made\s+|done\s+)?(?:on|at|using)\b|\b(?:done|made)\s+(?:a\s+)?(?:transaction|txn|purchase)\s+(?:of|for)\b/i;
const ANY_CARD = /(?<!debit\s)\w*card\b/i;

/** True when the text reports money moving on the user's own card / account in words other than "debited". */
export function cardOrAccountActivity(text: string): boolean {
  if (!/(?:rs\.?|inr|₹)\s*[\d,]/i.test(text)) return false;
  return (OWN_ACCOUNT.test(text) && CARD_ACTIVITY.test(text)) || (ANY_CARD.test(text) && TXN_MADE.test(text));
}

/** A payment / credit posted to the user's credit card: settles the card bill, never income. */
export function isCardBillPayment(text: string): boolean {
  return CARD_PAYMENT_CREDIT.test(text) && !CARD_REFUND.test(text) && !BANK_DEBIT.test(text);
}

/** Returns why the text is not a completed transaction, or null if it may be one. */
export function nonTransactionReason(text: string): string | null {
  if (!text || !text.trim()) return 'empty';
  for (const [re, why] of ALWAYS_NOT) if (re.test(text)) return why;
  const bankDebit = BANK_DEBIT.test(text);
  const ownActivity = cardOrAccountActivity(text);
  if (isCardBillPayment(text)) return 'credit card bill payment (transfer, not income)';
  if (CONFIRMATION.test(text) && !bankDebit && !ownActivity) return 'payment confirmation (the bank alert already counts it)';
  if (WALLET_TOPUP.test(text) && !bankDebit) return 'wallet top-up (transfer, not income)';
  if (FAILED.test(text) && !REFUND.test(text)) return 'failed or declined';
  if (MANDATE.test(text) && !DEBITED.test(text) && !ownActivity) return 'mandate / IPO / autopay notice';
  if (!EXECUTED.test(text) && !ownActivity) for (const [re, why] of UNLESS_EXECUTED) if (re.test(text)) return why;
  return null;
}

/** True when the wording shows money actually moved (used to rank confidence). */
export function hasExecutedWording(text: string): boolean {
  return EXECUTED.test(text) || cardOrAccountActivity(text);
}
