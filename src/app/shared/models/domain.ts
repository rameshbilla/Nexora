/**
 * Domain types shared by the app. They mirror the Postgres tables in
 * supabase/migrations. Money is always an integer number of paise (₹1 = 100 paise)
 * so totals never suffer floating-point rounding.
 */

export type Uuid = string;
/** ISO date `YYYY-MM-DD`. */
export type IsoDate = string;
/** ISO timestamp. */
export type IsoDateTime = string;
export type Paise = number;

export type RecordStatus = 'suggested' | 'confirmed' | 'rejected';
export type RecordSource = 'email' | 'sms' | 'shared' | 'manual' | 'import';

export interface Owned {
  id: Uuid;
  user_id: Uuid;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
  deleted_at?: IsoDateTime | null;
}

export interface Profile {
  id: Uuid;
  full_name: string;
  /** '' for accounts created with a mobile number. */
  email: string;
  /** E.164 mobile number for accounts created with one, else null. */
  phone?: string | null;
  avatar_path: string | null;
  plan: 'free' | 'premium';
  locale: string;
  timezone: string;
}

export type ThemePreference = 'system' | 'light' | 'dark';

export interface UserSettings extends Owned {
  theme: ThemePreference;
  biometric_required: boolean;
  ai_enabled: boolean;
  reminder_lead_days: number[];
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  snippet_retention_days: number;
  screen_privacy: boolean;
}

export type ConsentType = 'terms' | 'privacy' | 'ai_processing' | 'email_access' | 'sms_access';

export interface Consent extends Owned {
  consent_type: ConsentType;
  version: string;
  granted: boolean;
  granted_at: IsoDateTime | null;
  revoked_at: IsoDateTime | null;
}

export type ConnectionProvider = 'gmail' | 'outlook' | 'sms_device';
export type ConnectionStatus = 'active' | 'needs_reauth' | 'disconnected' | 'error';

export interface ConnectedAccount extends Owned {
  provider: ConnectionProvider;
  display_label: string;
  external_account_id: string;
  status: ConnectionStatus;
  last_synced_at: IsoDateTime | null;
  scopes: string[];
}

export type MessageCategorySlug =
  | 'important'
  | 'otp'
  | 'banking'
  | 'income'
  | 'expenses'
  | 'transactions'
  | 'bills'
  | 'refunds'
  | 'shopping'
  | 'insurance'
  | 'loans'
  | 'subscriptions'
  | 'personal'
  | 'spam'
  | 'uncategorized';

export type MessageChannel = 'email' | 'sms' | 'shared';

export interface Message extends Owned {
  connected_account_id: Uuid | null;
  channel: MessageChannel;
  external_id: string;
  sender: string;
  subject: string;
  snippet: string;
  received_at: IsoDateTime;
  category: MessageCategorySlug;
  category_source: 'rule' | 'ai' | 'user';
  confidence: number | null;
  is_important: boolean;
  is_read: boolean;
  is_archived: boolean;
}

export interface OtpCode extends Owned {
  message_id: Uuid | null;
  channel: MessageChannel;
  sender: string;
  code: string;
  received_at: IsoDateTime;
  expires_at: IsoDateTime;
}

export interface BankAccount extends Owned {
  bank_name: string;
  account_type: 'savings' | 'current' | 'credit_card' | 'debit_card' | 'wallet' | 'cash';
  last4: string;
  nickname: string | null;
  is_own: boolean;
  credit_limit: Paise | null;
  /** Balance the user entered when adding the account; alerts are applied on top of it. */
  opening_balance: Paise;
  /** Debit cards: last 4 of the bank account the card spends from (full number stays on the phone). */
  account_last4?: string | null;
  /** Name on the card / account, used to match UPI alerts that carry no account digits. */
  holder_name?: string | null;
}

export type TxnDirection = 'credit' | 'debit';
export type TxnChannel = 'upi' | 'neft' | 'imps' | 'rtgs' | 'atm' | 'card' | 'netbanking' | 'cheque' | 'cash' | 'other';

export interface TransactionCategory {
  id: Uuid;
  user_id: Uuid | null;
  name: string;
  kind: 'income' | 'expense' | 'transfer';
  icon: string;
  color: TileColor;
}

export interface Transaction extends Owned {
  bank_account_id: Uuid | null;
  direction: TxnDirection;
  amount: Paise;
  txn_at: IsoDateTime;
  channel: TxnChannel;
  counterparty: string;
  description: string;
  reference: string | null;
  category_id: Uuid | null;
  is_self_transfer: boolean;
  source: RecordSource;
  source_message_id: Uuid | null;
  status: RecordStatus;
  dedupe_key: string;
  /** Policy or loan this payment was for (debits only; set by the user). */
  linked_policy_id?: Uuid | null;
  linked_loan_id?: Uuid | null;
  /** The user's own comment ("Rent for Dec"). */
  note?: string | null;
}

export type BillType =
  | 'electricity'
  | 'water'
  | 'gas'
  | 'internet'
  | 'mobile_prepaid'
  | 'mobile_postpaid'
  | 'dth'
  | 'rent'
  | 'maintenance'
  | 'credit_card'
  | 'education'
  | 'other';

export type BillRecurrence = 'monthly' | 'bimonthly' | 'quarterly' | 'yearly' | 'none';
export type BillStatus = 'upcoming' | 'due_soon' | 'overdue' | 'paid' | 'partially_paid' | 'unconfirmed';

export interface Bill extends Owned {
  provider: string;
  bill_type: BillType;
  consumer_ref_last4: string | null;
  expected_amount: Paise;
  due_date: IsoDate;
  recurrence: BillRecurrence;
  autopay: boolean;
  status: RecordStatus;
  /** Credit card statements: minimum amount due. */
  min_due?: Paise | null;
}

export interface BillPayment extends Owned {
  bill_id: Uuid;
  transaction_id: Uuid | null;
  paid_amount: Paise;
  paid_at: IsoDateTime;
  reference: string | null;
  match_method: 'user' | 'deterministic' | 'ai_suggested';
  confirmed: boolean;
}

export type PolicyType = 'health' | 'life' | 'term' | 'vehicle' | 'lic' | 'general';
export type PremiumFrequency = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'single';

export interface InsurancePolicy extends Owned {
  insurer: string;
  policy_type: PolicyType;
  plan_name: string;
  /** Last 4 characters of the policy number (derived from `policy_number` on the server). */
  policy_no_last4: string | null;
  /** Full policy number. Shown masked; only the last 4 are displayed. */
  policy_number?: string | null;
  sum_insured: Paise;
  premium: Paise;
  premium_frequency: PremiumFrequency;
  start_date: IsoDate | null;
  expiry_date: IsoDate | null;
  renewal_date: IsoDate | null;
  maturity_date: IsoDate | null;
  /** When premiums stop (savings plans often pay for fewer years than the policy runs). */
  premium_end_date?: IsoDate | null;
  nominee_name: string | null;
  status: RecordStatus;
}

export type LoanType = 'personal' | 'home' | 'property' | 'insurance' | 'vehicle' | 'education' | 'gold' | 'other';

export interface Loan extends Owned {
  lender: string;
  loan_type: LoanType;
  account_last4: string | null;
  /** Full loan account number. Shown masked; only the last 4 are displayed. */
  account_number?: string | null;
  principal: Paise;
  /** Annual rate in basis points: 8.5% = 850. */
  interest_rate_bps: number;
  emi_amount: Paise;
  emi_day: number;
  tenure_months: number;
  start_date: IsoDate;
  outstanding: Paise;
  status: RecordStatus;
}

export interface EmiPayment extends Owned {
  loan_id: Uuid;
  installment_no: number;
  due_date: IsoDate;
  amount: Paise;
  transaction_id: Uuid | null;
  paid: boolean;
}

export type SubscriptionCycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface Subscription extends Owned {
  service: string;
  amount: Paise;
  cycle: SubscriptionCycle;
  next_renewal: IsoDate;
  active: boolean;
  status: RecordStatus;
}

export interface Expense extends Owned {
  amount: Paise;
  spent_on: IsoDate;
  category_id: Uuid | null;
  payment_mode: 'cash' | 'upi' | 'card' | 'other';
  note: string;
}

export interface Budget extends Owned {
  category_id: Uuid | null;
  month: IsoDate;
  limit_amount: Paise;
  alert_at_pct: number;
}

/** User rules ("payee X → category Y"). `match` / `action` are JSON whose shape depends on the rule kind. */
export interface AutomationRule extends Owned {
  match: Record<string, unknown>;
  action: Record<string, unknown>;
  enabled: boolean;
  priority: number;
}

export interface SavingsGoal extends Owned {
  name: string;
  target_amount: Paise;
  saved_amount: Paise;
  target_date: IsoDate | null;
}

export type NetWorthCategory = 'fd' | 'mutual_fund' | 'stocks' | 'gold' | 'property' | 'pf' | 'cash' | 'lent' | 'vehicle' | 'borrowed' | 'other';

/** Assets / liabilities the user enters for net worth (FDs, gold, money lent or borrowed...). */
export interface NetWorthItem extends Owned {
  kind: 'asset' | 'liability';
  category: NetWorthCategory;
  name: string;
  value: Paise;
  note: string;
}

export type ReminderEntity = 'bill' | 'emi' | 'policy' | 'subscription' | 'personal';

export interface Reminder extends Owned {
  entity_type: ReminderEntity;
  entity_id: Uuid | null;
  title: string;
  subtitle: string;
  amount: Paise | null;
  remind_at: IsoDateTime;
  due_date: IsoDate;
  done: boolean;
  dedupe_key: string;
}

export interface AppNotification extends Owned {
  title: string;
  body: string;
  sent_at: IsoDateTime;
  read_at: IsoDateTime | null;
  link: string | null;
}

export type DocumentBucket = 'policy-documents' | 'bills-and-receipts' | 'bank-statements' | 'personal-documents';

export interface StoredDocument extends Owned {
  bucket: DocumentBucket;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  doc_type: string;
  extraction_status: 'none' | 'pending' | 'done' | 'failed';
}

export type TileColor = 'blue' | 'green' | 'orange' | 'red' | 'violet' | 'amber' | 'teal';

/** Union of every table the app reads or writes, keyed by table name. */
export interface Tables {
  user_settings: UserSettings;
  consents: Consent;
  connected_accounts: ConnectedAccount;
  messages: Message;
  otp_codes: OtpCode;
  bank_accounts: BankAccount;
  transaction_categories: TransactionCategory;
  transactions: Transaction;
  bills: Bill;
  bill_payments: BillPayment;
  insurance_policies: InsurancePolicy;
  loans: Loan;
  emi_payments: EmiPayment;
  subscriptions: Subscription;
  expenses: Expense;
  budgets: Budget;
  savings_goals: SavingsGoal;
  automation_rules: AutomationRule;
  net_worth_items: NetWorthItem;
  reminders: Reminder;
  notifications: AppNotification;
  documents: StoredDocument;
}

export type TableName = keyof Tables;
export type Row<K extends TableName> = Tables[K];
export type NewRow<K extends TableName> = Omit<Tables[K], 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'>;
