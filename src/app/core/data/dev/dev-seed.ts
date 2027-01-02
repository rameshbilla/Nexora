/**
 * DEVELOPMENT-ONLY synthetic data. No real person, account or message is represented.
 * Loaded only when environment.useMockData is true (never in staging/production builds).
 */
import type { CalendarEventRow } from '../../../shared/models/domain';
import { Row, TableName } from '../../../shared/models/domain';
import { addDays, toIsoDate } from '../../../shared/domain/dates';
import { OTP_TTL_HOURS } from '../../../shared/domain/otp';

export const DEV_USER_ID = '00000000-0000-4000-8000-000000000001';
export const DEV_PROFILE = {
  id: DEV_USER_ID,
  full_name: 'Rahul Sharma',
  email: 'rahul@example.com',
  avatar_path: null,
  plan: 'premium' as const,
  locale: 'en-IN',
  timezone: 'Asia/Kolkata',
};

type Seed = { [K in TableName]: Row<K>[] };

let n = 0;
const id = () => `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`;
/** Finance-manager categories get their own sequence so the ids (and times) of the older seed rows don't shift. */
let finCat = 0;
const finCatId = () => `00000000-0000-4000-9100-${String(++finCat).padStart(12, '0')}`;

export function buildDevSeed(today: Date = new Date()): Seed {
  n = 0;
  finCat = 0;
  const now = today.toISOString();
  const base = { user_id: DEV_USER_ID, created_at: now, updated_at: now, deleted_at: null };
  const day = (offset: number) => toIsoDate(addDays(today, offset));
  const at = (offset: number, hour = 10) => {
    const d = addDays(today, offset);
    d.setHours(hour, 15, 0, 0);
    return d.toISOString();
  };

  const categories: Row<'transaction_categories'>[] = [
    { id: id(), user_id: null, name: 'Salary', kind: 'income', icon: 'cash-outline', color: 'green' },
    { id: id(), user_id: null, name: 'Shopping', kind: 'expense', icon: 'bag-handle-outline', color: 'red' },
    { id: id(), user_id: null, name: 'Utilities', kind: 'expense', icon: 'flash-outline', color: 'blue' },
    { id: id(), user_id: null, name: 'Food & Dining', kind: 'expense', icon: 'restaurant-outline', color: 'orange' },
    { id: id(), user_id: null, name: 'Transfers', kind: 'transfer', icon: 'swap-horizontal-outline', color: 'violet' },
    { id: id(), user_id: null, name: 'Travel', kind: 'expense', icon: 'car-outline', color: 'teal' },
    { id: id(), user_id: null, name: 'EMI & Loans', kind: 'expense', icon: 'home-outline', color: 'amber' },
    { id: id(), user_id: null, name: 'Refunds', kind: 'income', icon: 'return-down-back-outline', color: 'green' },
    { id: finCatId(), user_id: null, name: 'Groceries', kind: 'expense', icon: 'basket-outline', color: 'green' },
    { id: finCatId(), user_id: null, name: 'Electricity', kind: 'expense', icon: 'flash-outline', color: 'amber' },
    { id: finCatId(), user_id: null, name: 'Home Loan EMI', kind: 'expense', icon: 'home-outline', color: 'amber' },
    { id: finCatId(), user_id: null, name: 'Chit Payment', kind: 'expense', icon: 'people-outline', color: 'violet' },
    { id: finCatId(), user_id: null, name: 'Insurance', kind: 'expense', icon: 'shield-checkmark-outline', color: 'violet' },
    { id: finCatId(), user_id: null, name: 'Health', kind: 'expense', icon: 'heart-outline', color: 'red' },
    { id: finCatId(), user_id: null, name: 'Education', kind: 'expense', icon: 'school-outline', color: 'green' },
    { id: finCatId(), user_id: null, name: 'Other', kind: 'expense', icon: 'ellipsis-horizontal-outline', color: 'violet' },
    { id: finCatId(), user_id: null, name: 'Interest income', kind: 'income', icon: 'trending-up-outline', color: 'green' },
  ];
  const cat = (name: string) => categories.find((c) => c.name === name)!.id;

  const hdfc: Row<'bank_accounts'> = { ...base, id: id(), bank_name: 'HDFC Bank', account_type: 'savings', last4: '4521', nickname: 'Salary account', is_own: true, credit_limit: null, opening_balance: 6_371_900 };
  const sbiCard: Row<'bank_accounts'> = { ...base, id: id(), bank_name: 'SBI Card', account_type: 'credit_card', last4: '8830', nickname: null, is_own: true, credit_limit: 20_000_000, opening_balance: 0 };
  const icici: Row<'bank_accounts'> = { ...base, id: id(), bank_name: 'ICICI Bank', account_type: 'savings', last4: '1187', nickname: 'Savings', is_own: true, credit_limit: null, opening_balance: 1_500_000 };

  const txn = (
    offset: number,
    direction: 'credit' | 'debit',
    rupees: number,
    counterparty: string,
    account: Row<'bank_accounts'>,
    category: string,
    channel: Row<'transactions'>['channel'],
    extra: Partial<Row<'transactions'>> = {},
  ): Row<'transactions'> => ({
    ...base,
    id: id(),
    bank_account_id: account.id,
    direction,
    amount: rupees * 100,
    txn_at: at(offset, 9 + (n % 9)),
    channel,
    counterparty,
    description: `${direction === 'credit' ? 'Received from' : 'Paid to'} ${counterparty}`,
    reference: `UTR${(412300000000 + n * 7919).toString()}`,
    category_id: cat(category),
    is_self_transfer: false,
    source: 'email',
    source_message_id: null,
    status: 'confirmed',
    dedupe_key: `dev-${n}`,
    ...extra,
  });

  const transactions: Row<'transactions'>[] = [
    txn(-1, 'credit', 75_000, 'Salary Credited', hdfc, 'Salary', 'neft', { description: 'NEFT salary credit — Acme Technologies' }),
    txn(-2, 'debit', 2_499, 'Amazon Shopping', sbiCard, 'Shopping', 'card'),
    txn(-4, 'debit', 1_850, 'BSES Rajdhani', hdfc, 'Utilities', 'upi', { description: 'Electricity bill — BSES Rajdhani Power' }),
    txn(-6, 'debit', 850, 'UPI Payment — PhonePe', hdfc, 'Food & Dining', 'upi'),
    txn(-7, 'debit', 28_000, 'HDFC Home Loan EMI', hdfc, 'EMI & Loans', 'netbanking'),
    txn(-8, 'debit', 1_240, 'Swiggy', hdfc, 'Food & Dining', 'upi'),
    txn(-9, 'debit', 5_000, 'Own account transfer', hdfc, 'Transfers', 'imps', { is_self_transfer: true, description: 'Transfer to ICICI ••1187' }),
    txn(-9, 'credit', 5_000, 'Own account transfer', icici, 'Transfers', 'imps', { is_self_transfer: true, description: 'Transfer from HDFC ••4521' }),
    txn(-11, 'debit', 3_120, 'Big Bazaar', sbiCard, 'Shopping', 'card'),
    txn(-12, 'debit', 649, 'Netflix', sbiCard, 'Shopping', 'card'),
    txn(-13, 'debit', 4_380, 'Uber', hdfc, 'Travel', 'upi'),
    txn(-15, 'credit', 1_299, 'Myntra refund', hdfc, 'Refunds', 'upi'),
    txn(-17, 'debit', 2_200, 'Reliance Fresh', hdfc, 'Food & Dining', 'upi'),
    txn(-20, 'debit', 3_350, 'IndianOil petrol', sbiCard, 'Travel', 'card'),
    txn(-34, 'credit', 75_000, 'Salary Credited', hdfc, 'Salary', 'neft'),
    txn(-35, 'debit', 1_720, 'BSES Rajdhani', hdfc, 'Utilities', 'upi'),
    txn(-38, 'debit', 28_000, 'HDFC Home Loan EMI', hdfc, 'EMI & Loans', 'netbanking'),
    txn(-41, 'debit', 6_400, 'Croma', sbiCard, 'Shopping', 'card'),
    txn(-3, 'debit', 999, 'Spotify', sbiCard, 'Shopping', 'card', { status: 'suggested', source: 'email', description: 'Possible subscription renewal' }),
  ];

  const bills: Row<'bills'>[] = [
    { ...base, id: id(), provider: 'BSES Rajdhani', bill_type: 'electricity', consumer_ref_last4: '3301', expected_amount: 185_000, due_date: day(3), recurrence: 'monthly', autopay: false, status: 'confirmed' },
    { ...base, id: id(), provider: 'Airtel Xstream Fiber', bill_type: 'internet', consumer_ref_last4: '7712', expected_amount: 79_900, due_date: day(7), recurrence: 'monthly', autopay: false, status: 'confirmed' },
    { ...base, id: id(), provider: 'Jio Postpaid', bill_type: 'mobile_postpaid', consumer_ref_last4: '4410', expected_amount: 59_900, due_date: day(10), recurrence: 'monthly', autopay: false, status: 'confirmed' },
    { ...base, id: id(), provider: 'SBI Card', bill_type: 'credit_card', consumer_ref_last4: '8830', expected_amount: 850_000, due_date: day(15), recurrence: 'monthly', autopay: false, status: 'confirmed' },
    { ...base, id: id(), provider: 'Delhi Jal Board', bill_type: 'water', consumer_ref_last4: '0921', expected_amount: 42_000, due_date: day(-6), recurrence: 'bimonthly', autopay: false, status: 'confirmed' },
    { ...base, id: id(), provider: 'Society Maintenance', bill_type: 'maintenance', consumer_ref_last4: null, expected_amount: 250_000, due_date: day(-2), recurrence: 'monthly', autopay: false, status: 'confirmed' },
  ];

  const bill_payments: Row<'bill_payments'>[] = [
    { ...base, id: id(), bill_id: bills[4].id, transaction_id: null, paid_amount: 42_000, paid_at: at(-7), reference: 'DJB55120', match_method: 'user', confirmed: true },
    { ...base, id: id(), bill_id: bills[5].id, transaction_id: null, paid_amount: 250_000, paid_at: at(-3), reference: null, match_method: 'user', confirmed: true },
  ];

  const insurance_policies: Row<'insurance_policies'>[] = [
    { ...base, id: id(), insurer: 'HDFC ERGO', policy_type: 'health', plan_name: 'Health Insurance', policy_no_last4: '6612', sum_insured: 50_000_000, premium: 1_824_000, premium_frequency: 'yearly', start_date: day(-353), expiry_date: day(12), renewal_date: day(12), maturity_date: null, nominee_name: 'Priya Sharma', status: 'confirmed' },
    { ...base, id: id(), insurer: 'Royal Sundaram', policy_type: 'vehicle', plan_name: 'Car Insurance', policy_no_last4: '2087', sum_insured: 7_500_000, premium: 1_160_000, premium_frequency: 'yearly', start_date: day(-300), expiry_date: day(65), renewal_date: day(65), maturity_date: null, nominee_name: null, status: 'confirmed' },
    { ...base, id: id(), insurer: 'LIC', policy_type: 'lic', plan_name: 'LIC Jeevan Anand', policy_no_last4: '9034', sum_insured: 100_000_000, premium: 2_450_000, premium_frequency: 'yearly', start_date: '2019-03-12', expiry_date: '2044-03-12', renewal_date: day(110), maturity_date: '2044-03-12', nominee_name: 'Priya Sharma', status: 'confirmed' },
  ];

  const loanStart = addDays(today, -365 * 3);
  const loans: Row<'loans'>[] = [
    { ...base, id: id(), lender: 'HDFC Bank', loan_type: 'home', account_last4: '7781', principal: 450_000_000, interest_rate_bps: 865, emi_amount: 2_800_000, emi_day: Math.min(28, (today.getDate() + 6) % 28 + 1), tenure_months: 240, start_date: toIsoDate(loanStart), outstanding: 325_000_000, status: 'confirmed' },
    { ...base, id: id(), lender: 'Bajaj Finance', loan_type: 'vehicle', account_last4: '1209', principal: 60_000_000, interest_rate_bps: 990, emi_amount: 1_272_000, emi_day: 5, tenure_months: 60, start_date: day(-500), outstanding: 39_800_000, status: 'confirmed' },
  ];

  const subscriptions: Row<'subscriptions'>[] = [
    { ...base, id: id(), service: 'Netflix', amount: 64_900, cycle: 'monthly', next_renewal: day(18), active: true, status: 'confirmed' },
    { ...base, id: id(), service: 'Amazon Prime', amount: 149_900, cycle: 'yearly', next_renewal: day(140), active: true, status: 'confirmed' },
    { ...base, id: id(), service: 'Google One', amount: 13_000, cycle: 'monthly', next_renewal: day(9), active: true, status: 'confirmed' },
    { ...base, id: id(), service: 'Spotify', amount: 99_900, cycle: 'yearly', next_renewal: day(362), active: true, status: 'suggested' },
  ];

  const gmail: Row<'connected_accounts'> = { ...base, id: id(), provider: 'gmail', display_label: 'rahul@example.com', external_account_id: 'dev-gmail', status: 'active', last_synced_at: at(0, 8), scopes: ['gmail.readonly'] };
  const outlook: Row<'connected_accounts'> = { ...base, id: id(), provider: 'outlook', display_label: 'rahul.s@example.org', external_account_id: 'dev-outlook', status: 'active', last_synced_at: at(0, 8), scopes: ['Mail.Read'] };

  const msg = (
    offset: number,
    category: Row<'messages'>['category'],
    sender: string,
    subject: string,
    snippet: string,
    extra: Partial<Row<'messages'>> = {},
  ): Row<'messages'> => ({
    ...base,
    id: id(),
    connected_account_id: gmail.id,
    channel: 'email',
    external_id: `dev-msg-${n}`,
    sender,
    subject,
    snippet,
    received_at: at(offset, 8 + (n % 10)),
    category,
    category_source: 'ai',
    confidence: 0.93,
    is_important: category === 'important',
    is_read: offset < -2,
    is_archived: false,
    ...extra,
  });

  const messages: Row<'messages'>[] = [
    msg(0, 'important', 'Income Tax Department', 'Your ITR has been processed', 'Refund of ₹4,210 has been determined for AY 2026-27.'),
    msg(-1, 'important', 'HDFC ERGO', 'Policy renewal due in 12 days', 'Renew your Health Insurance policy ending 6612 to stay covered.'),
    msg(0, 'otp', 'HDFC Bank', 'One-time password', 'OTP for transaction at Amazon is ••••. Valid for 10 minutes.', { channel: 'sms', connected_account_id: null }),
    msg(-1, 'otp', 'Swiggy', 'Your login code', 'Use •••• to log in. Do not share.', { channel: 'sms', connected_account_id: null }),
    msg(-1, 'otp', 'DigiLocker', 'Verification code', 'Your DigiLocker verification code is ••••.'),
    msg(-1, 'banking', 'HDFC Bank', 'Salary credited to A/c XX4521', 'Rs.75,000.00 credited to A/c XX4521 by NEFT. Avl bal Rs.1,45,760.'),
    msg(-2, 'banking', 'SBI Card', 'Transaction alert', 'Rs.2,499 spent on SBI Card XX8830 at AMAZON.'),
    msg(-4, 'banking', 'HDFC Bank', 'UPI debit alert', 'Rs.1,850.00 debited from A/c XX4521 to BSES Rajdhani.'),
    msg(-6, 'banking', 'HDFC Bank', 'UPI debit alert', 'Rs.850.00 debited via PhonePe.'),
    msg(-9, 'banking', 'ICICI Bank', 'IMPS credit', 'Rs.5,000 credited to A/c XX1187 from own account.', { connected_account_id: outlook.id }),
    msg(-2, 'transactions', 'PhonePe', 'Payment successful', 'You paid ₹850 to Chai Point.'),
    msg(-4, 'transactions', 'Paytm', 'Payment received', 'You received ₹1,200 from Anil.'),
    msg(-5, 'transactions', 'Google Pay', 'You paid ₹4,380', 'Uber India — UPI ref 412365090211.'),
    msg(-1, 'bills', 'BSES Rajdhani', 'Your electricity bill is ready', 'Amount due ₹1,850. Due date in 3 days. CA no ••3301.'),
    msg(-3, 'bills', 'Airtel', 'Airtel Xstream bill', 'Bill of ₹799 for account ••7712 is due in 7 days.'),
    msg(-1, 'insurance', 'Royal Sundaram', 'Car insurance renewal notice', 'Your policy ••2087 expires soon. Renew now for ₹11,600.'),
    msg(-1, 'shopping', 'Amazon.in', 'Your order has shipped', 'Boat Airdopes 141 will arrive tomorrow.'),
    msg(-2, 'shopping', 'Myntra', 'Refund initiated', 'Refund of ₹1,299 for order #MYN4421 initiated.'),
    msg(-3, 'shopping', 'Flipkart', 'Big Billion Days preview', 'Early access deals on electronics.'),
    msg(-4, 'shopping', 'Swiggy Instamart', 'Order delivered', 'Your order of ₹642 was delivered.'),
    msg(-1, 'loans', 'HDFC Bank', 'Home loan EMI reminder', 'EMI of ₹28,000 for loan ••7781 due in 6 days.'),
    msg(-2, 'subscriptions', 'Spotify', 'Your Premium plan renews soon', 'Spotify Premium Individual ₹999 per year.'),
    msg(-3, 'personal', 'Ananya Rao', 'Weekend plans', 'Are we still on for Saturday?', { connected_account_id: outlook.id }),
    ...Array.from({ length: 12 }, (_, i) => msg(-i - 1, 'spam', `promo${i}@deals.example`, 'You have won a cash prize!', 'Click to claim your reward now.', { is_read: true })),
  ];

  const otp_codes: Row<'otp_codes'>[] = [
    { ...base, id: id(), message_id: messages[2].id, channel: 'sms', sender: 'HDFC Bank', code: '482913', received_at: at(0, 9), expires_at: new Date(new Date(at(0, 9)).getTime() + OTP_TTL_HOURS * 3_600_000).toISOString() },
    { ...base, id: id(), message_id: messages[3].id, channel: 'sms', sender: 'Swiggy', code: '7731', received_at: at(-1, 20), expires_at: new Date(new Date(at(-1, 20)).getTime() + OTP_TTL_HOURS * 3_600_000).toISOString() },
    { ...base, id: id(), message_id: messages[4].id, channel: 'email', sender: 'DigiLocker', code: '660152', received_at: at(-1, 11), expires_at: new Date(new Date(at(-1, 11)).getTime() + OTP_TTL_HOURS * 3_600_000).toISOString() },
  ];

  const consents: Row<'consents'>[] = (['terms', 'privacy', 'ai_processing', 'email_access'] as const).map((t) => ({
    ...base,
    id: id(),
    consent_type: t,
    version: '2026-11',
    granted: true,
    granted_at: now,
    revoked_at: null,
  }));

  const user_settings: Row<'user_settings'>[] = [
    { ...base, id: id(), theme: 'system', biometric_required: false, ai_enabled: true, reminder_lead_days: [3, 0], quiet_hours_start: '22:00', quiet_hours_end: '07:00', snippet_retention_days: 180, screen_privacy: true },
  ];

  const budgets: Row<'budgets'>[] = [
    { ...base, id: id(), category_id: null, month: toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1)), limit_amount: 6_000_000, alert_at_pct: 80 },
    { ...base, id: id(), category_id: cat('Food & Dining'), month: toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1)), limit_amount: 800_000, alert_at_pct: 80 },
    { ...base, id: id(), category_id: cat('Shopping'), month: toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1)), limit_amount: 1_000_000, alert_at_pct: 80 },
  ];

  const savings_goals: Row<'savings_goals'>[] = [
    { ...base, id: id(), name: 'Emergency fund', target_amount: 30_000_000, saved_amount: 18_500_000, target_date: day(240) },
    { ...base, id: id(), name: 'Goa trip', target_amount: 6_000_000, saved_amount: 2_200_000, target_date: day(95) },
  ];

  const expenses: Row<'expenses'>[] = [
    { ...base, id: id(), amount: 30_000, spent_on: day(-1), category_id: cat('Food & Dining'), payment_mode: 'cash', note: 'Vegetables' },
    { ...base, id: id(), amount: 12_000, spent_on: day(-3), category_id: cat('Travel'), payment_mode: 'cash', note: 'Auto fare' },
  ];

  const notifications: Row<'notifications'>[] = [
    { ...base, id: id(), title: 'Electricity bill due in 3 days', body: 'BSES Rajdhani · ₹1,850', sent_at: at(0, 9), read_at: null, link: '/finance/bills' },
    { ...base, id: id(), title: 'Salary credited', body: 'HDFC Bank ••4521 · ₹75,000', sent_at: at(-1, 10), read_at: null, link: '/tabs/finance' },
    { ...base, id: id(), title: 'Health insurance renews in 12 days', body: 'HDFC ERGO · ₹18,240', sent_at: at(-1, 9), read_at: at(-1, 12), link: '/finance/policies' },
    { ...base, id: id(), title: 'Credit card bill paid', body: 'SBI Card ••8830 · ₹8,500', sent_at: at(-5, 18), read_at: at(-5, 19), link: '/finance/cards' },
    { ...base, id: id(), title: 'Weekly summary', body: 'You spent ₹6,120 this week', sent_at: at(-9, 19), read_at: at(-8, 8), link: null },
  ];

  const documents: Row<'documents'>[] = [
    { ...base, id: id(), bucket: 'policy-documents', storage_path: `${DEV_USER_ID}/hdfc-ergo-policy.pdf`, file_name: 'HDFC ERGO policy schedule.pdf', mime_type: 'application/pdf', size_bytes: 482_113, sha256: 'dev1', doc_type: 'policy', extraction_status: 'done' },
    { ...base, id: id(), bucket: 'bills-and-receipts', storage_path: `${DEV_USER_ID}/bses-receipt.pdf`, file_name: 'BSES receipt March.pdf', mime_type: 'application/pdf', size_bytes: 96_201, sha256: 'dev2', doc_type: 'receipt', extraction_status: 'none' },
    { ...base, id: id(), bucket: 'personal-documents', storage_path: `${DEV_USER_ID}/rc.jpg`, file_name: 'Vehicle RC.jpg', mime_type: 'image/jpeg', size_bytes: 1_204_331, sha256: 'dev3', doc_type: 'vehicle', extraction_status: 'none' },
  ];

  return {
    user_settings,
    consents,
    connected_accounts: [gmail, outlook],
    messages,
    otp_codes,
    bank_accounts: [hdfc, sbiCard, icici],
    transaction_categories: categories,
    transactions,
    bills,
    bill_payments,
    bill_categories: [],
    recurring_bill_templates: [],
    bill_daily_entries: [],
    insurance_policies,
    loans,
    emi_payments: [],
    subscriptions,
    expenses,
    budgets,
    savings_goals,
    automation_rules: [],
    net_worth_items: [],
    reminders: [],
    notifications,
    documents,
    warranty_products: [],
    warranty_coverages: [],
    warranty_documents: [],
    warranty_service_history: [],
    warranty_claims: [],
    vault_persons: [],
    vault_categories: [],
    vault_tags: [],
    vault_entities: [],
    vault_documents: [],
    vault_document_sources: [],
    vault_document_tags: [],
    note_folders: [],
    notes: devNotes(today),
    note_attachments: [],
    smart_link_categories: [],
    smart_links: [],
    tasks: [],
    card_emis: [],
    rental_properties: [],
    rental_units: [],
    rental_tenants: [],
    rental_agreements: [],
    rental_rent_revisions: [],
    rental_agreement_tenants: [],
    rental_rent_dues: [],
    rental_payments: [],
    rental_payment_allocations: [],
    rental_audit_log: [],
    medicine_categories: [],
    medicine_master: [],
    medicine_sources: [],
    user_medicine_inventory: [],
    medicine_reminders: [],
    task_completions: [],
    ...devFinance(today),
    ...devEvents(today),
  };
}

/** A chit, money lent and borrowed, and a Slice account, so the finance manager screens have data. */
function devFinance(today: Date) {
  const day = (offset: number) => {
    const d = new Date(today.getTime() + offset * 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const stamp = new Date(today.getTime() - 60 * 86_400_000).toISOString();
  const base = { user_id: DEV_USER_ID, created_at: stamp, updated_at: stamp, deleted_at: null };
  const start = day(-75);
  const chitId = id();
  const chit: Row<'chit_funds'> = {
    ...base,
    id: chitId,
    name: 'Office chit',
    organizer: 'Sri Lakshmi Chits',
    chit_value: 2_00_000_00,
    months: 20,
    installment: 10_000_00,
    start_date: start,
    end_date: day(-75 + 600),
    due_day: Number(day(5).slice(8, 10)),
    members: 20,
    my_member_no: 7,
    payout_month: null,
    payout_amount: null,
    payout_date: null,
    auction_notes: 'Auction on the 1st Sunday',
    notes: '',
    remind_days: [3, 0],
    reminders_on: true,
    closed: false,
  };
  const ravi = id();
  const anil = id();
  const lending: Row<'lending_records'>[] = [
    { ...base, id: ravi, kind: 'lent', person_name: 'Ravi Kumar', mobile: '9876543210', principal: 50_000_00, rate_bps: 200, method: 'simple', frequency: 'monthly', start_date: day(-95), due_date: day(90), schedule: 'monthly_interest', tenure_months: null, notes: 'For his shop', reminders_on: true, closed_on: null },
    { ...base, id: anil, kind: 'borrowed', person_name: 'Anil', mobile: null, principal: 20_000_00, rate_bps: 1200, method: 'simple', frequency: 'yearly', start_date: day(-40), due_date: day(20), schedule: 'one_time', tenure_months: null, notes: '', reminders_on: true, closed_on: null },
  ];
  const slice = id();
  return {
    chit_funds: [chit],
    chit_installments: [
      { ...base, id: id(), chit_id: chitId, month_no: 1, due_date: day(-70), amount_due: 10_000_00, dividend: 0, paid_amount: 10_000_00, paid_on: day(-71), payment_mode: 'upi', reference: null, notes: '' },
      { ...base, id: id(), chit_id: chitId, month_no: 2, due_date: day(-40), amount_due: 8_800_00, dividend: 1_200_00, paid_amount: 8_800_00, paid_on: day(-40), payment_mode: 'cash', reference: null, notes: '' },
    ] as Row<'chit_installments'>[],
    lending_records: lending,
    lending_rate_changes: [] as Row<'lending_rate_changes'>[],
    lending_payments: [
      { ...base, id: id(), record_id: ravi, kind: 'payment', paid_on: day(-65), amount: 1_000_00, principal_part: 0, interest_part: 1_000_00, method: 'upi', principal_after: 50_000_00, interest_pending_after: 0, notes: '' },
      { ...base, id: id(), record_id: ravi, kind: 'payment', paid_on: day(-34), amount: 11_000_00, principal_part: 10_000_00, interest_part: 1_000_00, method: 'cash', principal_after: 40_000_00, interest_pending_after: 0, notes: 'Part repayment' },
    ] as Row<'lending_payments'>[],
    interest_accounts: [
      { ...base, id: slice, institution: 'Slice', nickname: 'Slice savings', account_type: 'savings', preset: 'slice', bank_account_id: null, opening_balance: 51_000_00, opening_date: day(-10), rate_bps: 530, day_basis: 365, calc_method: 'fixed_daily', fixed_daily: 7_41, credit_frequency: 'daily', maturity_date: null, monthly_deposit: null, notes: '', reminders_on: true },
    ] as Row<'interest_accounts'>[],
    bank_interest_entries: [-9, -8, -7, -6, -5, -4, -3].map((o) => ({ ...base, id: id(), account_id: slice, entry_date: day(o), kind: 'credit', amount: 7_41, opening_balance: null, closing_balance: null, notes: '' })) as Row<'bank_interest_entries'>[],
    finance_attachments: [] as Row<'finance_attachments'>[],
  };
}

/** Two sample notes so the Notes screens have something to show in development. */
function devNotes(today: Date): Row<'notes'>[] {
  const at = (days: number) => new Date(today.getTime() + days * 86_400_000).toISOString();
  const base = { user_id: DEV_USER_ID, folder_id: null, category_id: null, trashed_at: null, last_viewed_at: null, deleted_at: null, is_archived: false };
  return [
    {
      ...base,
      id: id(),
      title: 'Groceries',
      content: '<ul data-check="1"><li data-done="1">Milk</li><li>Rice 5 kg</li><li>Tomatoes</li></ul>',
      tags: ['home'],
      color: 'green',
      is_pinned: true,
      is_favorite: false,
      reminder_at: null,
      edited_at: at(-1),
      created_at: at(-3),
      updated_at: at(-1),
    },
    {
      ...base,
      id: id(),
      title: 'Trip ideas',
      content: '<h2>Goa, March</h2><p>Book the <b>train</b> early. Check the beach shack list.</p>',
      tags: ['travel'],
      color: 'default',
      is_pinned: false,
      is_favorite: true,
      reminder_at: at(2),
      edited_at: at(-5),
      created_at: at(-6),
      updated_at: at(-5),
    },
  ];
}

/** A few birthdays, an anniversary and everyday events, so the Calendar and Events screens have data. */
function devEvents(today: Date): { calendar_events: CalendarEventRow[]; calendar_event_exceptions: [] } {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = (offset: number, yearsBack = 0) => {
    const d = new Date(today.getTime() + offset * 86_400_000);
    d.setFullYear(d.getFullYear() - yearsBack);
    return iso(d);
  };
  let n = 0;
  const stamp = new Date(today.getTime() - 40 * 86_400_000).toISOString();
  const ev = (p: Partial<CalendarEventRow>): CalendarEventRow => ({
    id: `00000000-0000-4000-9200-${String(++n).padStart(12, '0')}`,
    user_id: DEV_USER_ID, created_at: stamp, updated_at: stamp, deleted_at: null,
    category: 'personal', title: '', start_date: day(0), end_date: null, all_day: true, start_time: null, end_time: null,
    description: '', location: '', contact_name: '', contact_phone: null, notes: '',
    person_name: '', person2_name: '', relationship: '', year_known: true,
    recurrence: 'none', repeat_interval: 1, repeat_weekdays: [], repeat_until: null, repeat_count: null,
    status: null, reminders_on: true, remind_days: [0, 1], remind_time: '09:00', series_id: null,
    ...p,
  });
  return {
    calendar_events: [
      ev({ category: 'birthday', person_name: 'Asha', relationship: 'Sister', start_date: day(3, 29), recurrence: 'yearly', contact_phone: '+919876543210' }),
      ev({ category: 'birthday', person_name: 'Ravi', relationship: 'Friend', start_date: day(-20, 41), recurrence: 'yearly' }),
      ev({ category: 'anniversary', person_name: 'Mom', person2_name: 'Dad', start_date: day(12, 34), recurrence: 'yearly', remind_days: [0, 7] }),
      ev({ category: 'office', title: 'Team sync', start_date: day(-30), all_day: false, start_time: '10:30', end_time: '11:00', recurrence: 'weekly', location: 'Room 4B', remind_days: [0] }),
      ev({ category: 'medical', title: 'Dental check-up', start_date: day(-5), all_day: false, start_time: '17:00', location: 'Smile Clinic', reminders_on: false }),
    ],
    calendar_event_exceptions: [],
  };
}
