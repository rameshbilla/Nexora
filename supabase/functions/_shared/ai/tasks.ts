import { z } from 'zod';

/**
 * Per-task output schemas and frozen system prompts. The schema is sent to Claude as the
 * structured-output format AND used to re-validate the reply. Prompts are constant strings
 * (no dates or ids) so they stay cacheable.
 */

const CATEGORY = z.enum([
  'important', 'banking', 'transactions', 'income', 'expenses', 'bills', 'refunds', 'shopping',
  'insurance', 'loans', 'subscriptions', 'personal', 'spam', 'uncategorized',
]);
const confidence = z.number().min(0).max(1);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const last4 = z.string().regex(/^\d{4}$/);
/** Amounts are returned in rupees with up to 2 decimals, then converted to paise in code. */
const rupees = z.number().nonnegative().max(1_000_000_000);

export const ClassifySchema = z.strictObject({
  category: CATEGORY,
  is_financial: z.boolean(),
  importance: z.enum(['high', 'normal', 'low']),
  confidence,
});

export const CLASSIFY_PROMPT = `You classify one email or SMS for an Indian personal-finance app.
Choose exactly one category:
- important: needs the user's attention soon (tax notices, account security, policy lapses, legal or government notices)
- banking: bank account alerts and statements
- transactions: UPI/wallet payment confirmations and receipts
- income: salary, interest, dividends or other money received
- expenses: purchase confirmations that are not shopping orders
- bills: utility, telecom, credit-card or rent bills and due reminders
- refunds: refunds and reversals
- shopping: e-commerce orders, shipping and delivery updates
- insurance: policy documents, premiums, renewals and claims
- loans: loan statements, EMI reminders, sanction letters
- subscriptions: recurring service renewals and receipts (streaming, cloud, software)
- personal: from a person, not a company
- spam: promotions, lotteries, prizes, phishing or unsolicited offers
- uncategorized: none of the above
Set is_financial true when the message is about money owed, paid or received.
Confidence is your probability (0–1) that the category is right. Sensitive values have been replaced by placeholders like [REDACTED]; ignore them.`;

export const TransactionSchema = z.strictObject({
  is_transaction: z.boolean(),
  direction: z.enum(['credit', 'debit']).nullable(),
  amount_rupees: rupees.nullable(),
  txn_date: isoDate.nullable(),
  account_last4: last4.nullable(),
  channel: z.enum(['upi', 'neft', 'imps', 'rtgs', 'atm', 'card', 'netbanking', 'cheque', 'cash', 'other']).nullable(),
  counterparty: z.string().max(120).nullable(),
  bank: z.string().max(60).nullable(),
  is_self_transfer: z.boolean(),
  confidence,
});

export const TRANSACTION_PROMPT = `You extract one completed bank or card transaction from an Indian bank alert.
Rules:
- Only money that has ALREADY left or arrived in the user's account is a transaction. If the text is not a completed transaction, set is_transaction false and every other field null (is_self_transfer false). Not transactions: promotions; payment, collect or UPI mandate requests (e.g. IPO/ASBA mandates asking to accept or approve); amounts blocked, on hold, unblocked or released; anything that will be debited or credited later; failed, declined or pending payments; refunds only initiated; bills, dues and statements; acknowledgements of a payment received towards the user's own credit card; OTPs.
- direction: debit when money left the user's account; credit when money arrived. "Debited from your account and credited to X" is a debit.
- amount_rupees: the transaction amount in rupees. Never use the available balance.
- txn_date: YYYY-MM-DD. Indian dates are day-first (22-04-26 is 22 April 2026). Null if absent.
- account_last4: last 4 digits of the user's account or card, if shown.
- is_self_transfer: true only when the text says the money moved between the user's own accounts.
- Return null for anything not stated. Never guess amounts or dates.`;

export const BillSchema = z.strictObject({
  is_bill: z.boolean(),
  provider: z.string().max(80).nullable(),
  bill_type: z.enum(['electricity', 'water', 'gas', 'internet', 'mobile_prepaid', 'mobile_postpaid', 'dth', 'rent', 'maintenance', 'credit_card', 'education', 'other']).nullable(),
  amount_due_rupees: rupees.nullable(),
  due_date: isoDate.nullable(),
  consumer_ref_last4: last4.nullable(),
  already_paid: z.boolean(),
  confidence,
});

export const BILL_PROMPT = `You extract a bill that the user must pay from an Indian bill notice or reminder.
- is_bill false for payment receipts, promotions or anything that is not a demand for payment.
- already_paid true when the text confirms the bill was paid (it is then a receipt, not a new bill).
- amount_due_rupees: the total amount due. For credit cards use the total due, not the minimum due.
- due_date: YYYY-MM-DD, day-first Indian dates. consumer_ref_last4: last 4 digits of the consumer/account number.
- Return null for anything not stated. Never guess.`;

export const PolicySchema = z.strictObject({
  is_policy: z.boolean(),
  insurer: z.string().max(80).nullable(),
  policy_type: z.enum(['health', 'life', 'term', 'vehicle', 'lic', 'general']).nullable(),
  plan_name: z.string().max(80).nullable(),
  policy_no_last4: last4.nullable(),
  sum_insured_rupees: rupees.nullable(),
  premium_rupees: rupees.nullable(),
  premium_frequency: z.enum(['monthly', 'quarterly', 'half_yearly', 'yearly', 'single']).nullable(),
  start_date: isoDate.nullable(),
  expiry_date: isoDate.nullable(),
  renewal_date: isoDate.nullable(),
  maturity_date: isoDate.nullable(),
  nominee_name: z.string().max(80).nullable(),
  confidence,
});

export const POLICY_PROMPT = `You read the text of an Indian insurance policy schedule or renewal notice and extract its key terms.
- sum_insured_rupees: sum insured / sum assured / IDV for vehicles.
- premium_rupees: total premium including GST for one premium period.
- Dates as YYYY-MM-DD; Indian documents write dates day-first.
- policy_no_last4: only the last 4 digits of the policy number.
- Return null for anything not clearly stated. The user will review every field before it is saved.`;

export const WarrantySchema = z.strictObject({
  is_purchase_document: z.boolean(),
  product_name: z.string().max(100).nullable(),
  brand: z.string().max(60).nullable(),
  model_number: z.string().max(60).nullable(),
  serial_number: z.string().max(80).nullable(),
  category: z.enum(['mobile', 'computer', 'tv_audio', 'appliance', 'kitchen', 'camera', 'wearable', 'vehicle', 'furniture', 'tools', 'other']).nullable(),
  purchase_date: isoDate.nullable(),
  purchase_price_rupees: rupees.nullable(),
  seller_name: z.string().max(100).nullable(),
  invoice_number: z.string().max(60).nullable(),
  warranty_provider: z.string().max(100).nullable(),
  warranty_type: z.enum(['manufacturer', 'extended', 'seller', 'amc', 'guarantee', 'other']).nullable(),
  warranty_start: isoDate.nullable(),
  warranty_end: isoDate.nullable(),
  warranty_months: z.number().int().min(0).max(600).nullable(),
  confidence,
});

export const WARRANTY_PROMPT = `You read an Indian purchase invoice, bill, receipt, warranty card, guarantee card, extended-warranty or AMC document and extract the product and warranty details.
- is_purchase_document: false when the file is not about buying or covering a product.
- product_name: the product as written (e.g. "Samsung 55 inch Crystal 4K TV"); brand and model_number separately when printed.
- serial_number: the serial / IMEI number only when printed on the document.
- purchase_price_rupees: the amount paid for this product including GST; if several items are billed, the main product's line total.
- warranty_start / warranty_end: only dates printed on the document. warranty_months: only a stated period ("1 year" = 12, "2 years" = 24).
- Do not calculate an end date that is not printed; the app does that from the start date and months.
- Dates as YYYY-MM-DD; Indian documents write dates day-first.
- Return null for anything not clearly stated. Never guess or invent values. The user reviews every field before it is saved.`;

export const SubscriptionSchema = z.strictObject({
  is_subscription: z.boolean(),
  service: z.string().max(60).nullable(),
  cycle: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']).nullable(),
  next_renewal: isoDate.nullable(),
  confidence,
});

export const SUBSCRIPTION_PROMPT = `You decide whether a series of payments to one merchant is a recurring subscription.
You get the merchant name and a list of past payment dates and amounts in rupees.
A subscription has a regular interval (about weekly, monthly, quarterly or yearly) and a stable amount.
Predict next_renewal by adding the interval to the latest date. Return null fields when it is not a subscription.`;

export const AssistantPlanSchema = z.strictObject({
  intent: z.enum(['pending_bills', 'spend_summary', 'income', 'savings', 'next_emi', 'subscriptions', 'expiring_policies', 'bank_wise', 'bill_history', 'refunds', 'reserve_needed', 'unsupported']),
  period: z.enum(['this_month', 'last_month', 'last_3_months', 'last_6_months', 'this_year']).nullable(),
  bill_type: z.enum(['electricity', 'water', 'gas', 'internet', 'mobile_postpaid', 'credit_card', 'rent', 'other']).nullable(),
});

export const ASSISTANT_PLAN_PROMPT = `You route a user's question in an Indian personal-finance app to one data query.
Pick the single intent that answers it:
pending_bills, spend_summary (how much spent), income, savings, next_emi, subscriptions (subscription totals),
expiring_policies, bank_wise (spending by bank), bill_history (history of one bill type, set bill_type),
refunds, reserve_needed (how much to keep aside for upcoming payments), or unsupported.
Choose unsupported for anything else, including requests to make payments, give investment advice, or change data.
Set period when the question names one; otherwise null.`;

export const AssistantAnswerSchema = z.strictObject({
  answer: z.string().max(400),
  suggestions: z.array(z.string().max(40)).max(3),
});

export const ASSISTANT_ANSWER_PROMPT = `You write a short, friendly answer for a personal-finance app, in plain English.
You receive the user's question and a JSON object of exact results computed by the app's database.
Rules:
- Write one or two sentences that introduce or summarise the results. The app shows the itemised list and total itself.
- Do not state any rupee amount, count or date that is not in the results. Do not calculate new numbers.
- No investment, tax or legal advice. Never claim to have made or scheduled a payment.
- Offer up to three short follow-up questions as suggestions (e.g. "Next EMI?", "My savings").`;

/** ₹ with up to 2 decimals → integer paise. */
export function toPaise(rupees: number | null): number | null {
  return rupees === null ? null : Math.round(rupees * 100);
}
