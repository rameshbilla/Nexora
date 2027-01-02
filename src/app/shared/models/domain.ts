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

/** "system" = automatic: light by day, dark from 6 PM to 6 AM. */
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
  /** Finance reminder switches (see shared/domain/finance-alerts.ts). */
  finance_alerts?: Partial<FinanceAlertPrefs>;
}

/** Finance notification categories; each can be turned off. Times are "HH:MM". */
export interface FinanceAlertPrefs {
  daily_expense: boolean;
  daily_expense_time: string;
  chit_due: boolean;
  lending_collection: boolean;
  repayment_due: boolean;
  bank_interest: boolean;
  bank_interest_time: string;
  monthly_summary: boolean;
  /** Morning / evening summary notifications (Phase 1: daily summary). */
  morning_summary: boolean;
  morning_time: string;
  evening_summary: boolean;
  evening_time: string;
  /** Sunday evening summary of the week's money and tasks. */
  weekly_summary: boolean;
  weekly_time: string;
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
export type BillStatus = 'upcoming' | 'due_soon' | 'overdue' | 'paid' | 'partially_paid' | 'unconfirmed' | 'cancelled';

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
  // Bills Manager (absent on bills saved before it).
  name?: string;
  category_id?: Uuid | null;
  /** The recurring template that created this cycle. */
  template_id?: Uuid | null;
  dedupe_key?: string | null;
  billing_date?: IsoDate | null;
  /** Amount carried over from the last bill; waits for the real one. */
  amount_estimated?: boolean;
  payment_method?: BillPayMethod | null;
  notes?: string;
  /** Days before the due date (0 = on the day, -1 = after it); null = the general setting. */
  remind_days?: number[] | null;
  remind_on?: boolean;
  cancelled_at?: IsoDateTime | null;
}

export type BillPayMethod = 'cash' | 'upi' | 'bank_transfer' | 'debit_card' | 'credit_card' | 'net_banking' | 'other';
export type BillFrequency = 'daily' | 'weekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'custom';

export interface BillCategory extends Owned {
  /** Built-in categories have a slug; the user's own do not. */
  slug: string | null;
  name: string;
  icon: string;
  color: TileColor;
  description: string;
  active: boolean;
  sort_order: number;
}

/** What repeats: each cycle becomes its own bill, so changing this never changes past bills. */
export interface BillTemplate extends Owned {
  name: string;
  category_id: Uuid | null;
  bill_type: BillType;
  provider: string;
  consumer_ref_last4: string | null;
  frequency: BillFrequency;
  interval_count: number;
  interval_unit: 'day' | 'week' | 'month';
  start_date: IsoDate;
  first_due_date: IsoDate;
  end_date: IsoDate | null;
  amount_type: 'fixed' | 'variable';
  amount: Paise;
  payment_method: BillPayMethod | null;
  autopay: boolean;
  notes: string;
  status: 'active' | 'paused' | 'stopped';
  remind_on: boolean;
  remind_days: number[];
  /** Daily items only. */
  unit: string;
  default_qty: number | null;
  unit_price: Paise | null;
  auto_entries: boolean;
  /** Daily items: the month's bill is due this many days after the month ends. */
  due_after_days: number;
  generated_until: IsoDate | null;
}

/** One day of a daily item ("1.5 litres of milk"). The month's entries add up to one bill. */
export interface BillDailyEntry extends Owned {
  template_id: Uuid;
  bill_id: Uuid | null;
  entry_date: IsoDate;
  quantity: number;
  unit_price: Paise;
  amount: Paise;
  vendor: string;
  notes: string;
  dedupe_key: string | null;
}

export interface BillPayment extends Owned {
  bill_id: Uuid;
  transaction_id: Uuid | null;
  paid_amount: Paise;
  paid_at: IsoDateTime;
  reference: string | null;
  match_method: 'user' | 'deterministic' | 'ai_suggested';
  confirmed: boolean;
  /** Paid from (null = cash or not given); `transaction_id` is the expense in Daily Money. */
  bank_account_id?: Uuid | null;
  method?: BillPayMethod | null;
  notes?: string;
  /** A single day's payment of a daily item. */
  daily_entry_id?: Uuid | null;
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
  /** How the loan is shared between people (missing or null: not split). */
  split?: LoanSplit | null;
}

export type LoanSplitMethod = 'equal' | 'percent' | 'amount';

export interface LoanSplitPerson {
  id: Uuid;
  name: string;
  /** The app's user, who pays the bank. */
  self: boolean;
  /** Relative share: 1 each (equal), basis points (percent) or paise of the EMI (amount). */
  weight: number;
}

/** Money a person paid the user back for their share. */
export interface LoanSplitPayment {
  id: Uuid;
  person_id: Uuid;
  paid_on: IsoDate;
  amount: Paise;
}

export interface LoanSplit {
  method: LoanSplitMethod;
  /** EMIs due from this date on are shared. */
  from: IsoDate;
  people: LoanSplitPerson[];
  payments: LoanSplitPayment[];
}

export interface EmiPayment extends Owned {
  loan_id: Uuid;
  installment_no: number;
  due_date: IsoDate;
  amount: Paise;
  transaction_id: Uuid | null;
  paid: boolean;
}

// ---------------------------------------------------------------- Rental Manager

export type RentalPropertyType = 'independent_house' | 'apartment_building' | 'multi_floor' | 'flat' | 'commercial' | 'other';
export type UnitStatus = 'vacant' | 'occupied' | 'reserved' | 'maintenance';
export type BillingFrequency = 'monthly' | 'weekly';
export type BillingCycle = 'calendar_month' | 'move_in_date';
export type MonthEndFallback = 'last_day' | 'next_month_first';
export type LateFeeType = 'none' | 'flat' | 'per_day' | 'percent';
export type Proration = 'full_period' | 'daily';
export type Responsibility = 'joint' | 'equal' | 'custom';
export type RentPaymentMode = 'cash' | 'upi' | 'bank_transfer' | 'neft' | 'imps' | 'cheque' | 'other';
export type Verification = 'unverified' | 'verified' | 'rejected';

export interface RentalProperty extends Owned {
  property_name: string;
  property_code: string;
  property_type: RentalPropertyType;
  address: string;
  city: string;
  state: string;
  pin_code: string;
  description: string;
  status: 'active' | 'archived';
  archived_at: IsoDateTime | null;
}

export interface RentalUnit extends Owned {
  property_id: Uuid;
  unit_code: string;
  house_number: string;
  floor_number: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  area_sqft: number | null;
  expected_rent: Paise;
  expected_deposit: Paise;
  occupancy_status: UnitStatus;
  available_from: IsoDate | null;
  notes: string;
}

export interface RentalTenant extends Owned {
  full_name: string;
  mobile_number: string;
  alternate_mobile: string;
  email: string;
  permanent_address: string;
  occupation: string;
  id_proof_type: string;
  id_proof_last4: string;
  emergency_contact_name: string;
  emergency_contact_mobile: string;
  notes: string;
}

export interface RentalAgreement extends Owned {
  unit_id: Uuid;
  status: 'draft' | 'active' | 'ended';
  /** Rent per period: per month, or per week for weekly billing. */
  monthly_rent: Paise;
  deposit_amount: Paise;
  deposit_received: Paise;
  billing_frequency: BillingFrequency;
  billing_cycle_type: BillingCycle;
  rent_due_day: number;
  month_end_fallback: MonthEndFallback;
  start_date: IsoDate;
  end_date: IsoDate | null;
  first_billing_date: IsoDate | null;
  grace_days: number;
  late_fee_type: LateFeeType;
  late_fee_amount: Paise;
  late_fee_percent_bps: number;
  proration: Proration;
  responsibility_type: Responsibility;
  ended_on: IsoDate | null;
  end_reason: string;
  notes: string;
}

export interface RentRevision extends Owned {
  agreement_id: Uuid;
  effective_date: IsoDate;
  monthly_rent: Paise;
  note: string;
}

export interface AgreementTenant extends Owned {
  agreement_id: Uuid;
  tenant_id: Uuid;
  occupancy_start: IsoDate;
  occupancy_end: IsoDate | null;
  is_primary: boolean;
  contact_permission: boolean;
  rent_share_amount: Paise | null;
  rent_share_bps: number | null;
  notes: string;
}

export interface RentDue extends Owned {
  agreement_id: Uuid;
  period_key: string;
  period_start: IsoDate;
  period_end: IsoDate;
  due_date: IsoDate;
  rent_amount: Paise;
  late_fee: Paise;
  adjustment: Paise;
  status: 'open' | 'waived' | 'cancelled';
  notes: string;
}

export interface RentPayment extends Owned {
  agreement_id: Uuid;
  tenant_id: Uuid | null;
  payment_date: IsoDate;
  amount: Paise;
  payment_mode: RentPaymentMode;
  entry_type: 'manual' | 'reference';
  received_by: string;
  txn_reference: string;
  bank_name: string;
  upi_app: string;
  txn_date: IsoDate | null;
  payer_name: string;
  verification: Verification;
  verified_at: IsoDateTime | null;
  status: 'active' | 'reversed';
  reversed_at: IsoDateTime | null;
  reversal_reason: string;
  notes: string;
}

export interface PaymentAllocation extends Owned {
  payment_id: Uuid;
  due_id: Uuid;
  amount: Paise;
  reversed_at: IsoDateTime | null;
}

export interface RentalAuditEntry extends Owned {
  agreement_id: Uuid | null;
  entity: string;
  entity_id: Uuid | null;
  action: string;
  detail: string;
}

// ---------------------------------------------------------------- Medicine Manager

export type DosageForm = '' | 'tablet' | 'capsule' | 'syrup' | 'suspension' | 'drops' | 'cream' | 'ointment' | 'gel' | 'lotion' | 'injection' | 'inhaler' | 'spray' | 'powder' | 'patch' | 'suppository' | 'other';
export type MedicineVerification = 'unverified' | 'verified' | 'needs_recheck';
export type MedicineSourceType = 'label' | 'cdsco' | 'government' | 'manufacturer' | 'reference' | 'other';

/** Built-in categories have no owner. */
export interface MedicineCategory extends Omit<Owned, 'user_id'> {
  user_id: Uuid | null;
  category_name: string;
  description: string;
}

/** A medicine the user saved. Empty text / null / 'unknown' means "not recorded", never "none". */
export interface Medicine extends Owned {
  medicine_name: string;
  generic_name: string;
  brand_name: string;
  manufacturer: string;
  category_id: Uuid | null;
  active_ingredients: string;
  strength: string;
  dosage_form: DosageForm;
  uses: string;
  age_restrictions: string;
  /** Years. */
  min_age: number | null;
  max_age: number | null;
  side_effects: string;
  contraindications: string;
  allergy_warnings: string;
  /** Pregnancy and breastfeeding. */
  pregnancy_warnings: string;
  drug_interactions: string;
  prescription_required: 'yes' | 'no' | 'unknown';
  otc_status: 'otc' | 'not_otc' | 'unknown';
  /** India: schedule printed on the pack. H, H1 and X need a prescription. */
  drug_schedule: '' | 'G' | 'H' | 'H1' | 'X';
  storage_instructions: string;
  source_reference: string;
  verification_status: MedicineVerification;
  last_verified_at: IsoDateTime | null;
  image_document_id: Uuid | null;
  personal_notes: string;
  archived_at: IsoDateTime | null;
}

export interface MedicineSource extends Owned {
  medicine_id: Uuid;
  source_type: MedicineSourceType;
  source_name: string;
  source_url: string;
  verification_status: 'unverified' | 'verified';
  verified_date: IsoDate | null;
  reviewer: string;
  version: string;
}

/** A pack in the user's medicine cabinet. */
export interface MedicineStock extends Owned {
  medicine_id: Uuid;
  quantity: number;
  unit: string;
  purchase_date: IsoDate | null;
  expiry_date: IsoDate | null;
  batch_number: string;
  storage_location: string;
  /** A Personal Vault person. */
  family_member_id: Uuid | null;
  personal_notes: string;
  reminders_on: boolean;
  reminder_days: number[];
}

export interface MedicineReminder extends Owned {
  inventory_id: Uuid;
  reminder_type: 'expiry' | 'refill';
  reminder_date: IsoDate;
  notification_status: 'scheduled' | 'dismissed';
}

/** A credit card purchase (or amount) paid back in monthly instalments on the card bill. */
export interface CardEmi extends Owned {
  card_id: Uuid;
  /** The card spend that was converted, if it is in Nexora (it then stops counting in full). */
  transaction_id: Uuid | null;
  title: string;
  principal: Paise;
  /** Annual rate in basis points: 15% = 1500 (0 = no-cost EMI). */
  interest_rate_bps: number;
  tenure_months: number;
  emi_amount: Paise;
  /** Fee + GST, billed with the first instalment. */
  processing_fee: Paise;
  first_emi_date: IsoDate;
  /** Closed early: the balance is billed on this date. */
  closed_on: IsoDate | null;
  notes: string;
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

export type ReminderEntity = 'bill' | 'emi' | 'policy' | 'subscription' | 'personal' | 'warranty' | 'vault' | 'note' | 'chit' | 'lending' | 'interest' | 'event' | 'link' | 'task' | 'medicine';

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

export type DocumentBucket = 'policy-documents' | 'bills-and-receipts' | 'bank-statements' | 'personal-documents' | 'warranty-documents' | 'note-attachments';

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

export type WarrantyCategory = 'mobile' | 'computer' | 'tv_audio' | 'appliance' | 'kitchen' | 'camera' | 'wearable' | 'vehicle' | 'furniture' | 'tools' | 'other';
export type WarrantyType = 'manufacturer' | 'extended' | 'seller' | 'amc' | 'guarantee' | 'other';

/** A product the user owns, with its purchase and main warranty details. */
export interface WarrantyProduct extends Owned {
  name: string;
  brand: string;
  model_number: string;
  serial_number: string;
  /** Registration number, for the Vehicle category ('' otherwise). */
  vehicle_number: string;
  category: WarrantyCategory;
  purchase_date: IsoDate | null;
  purchase_price: Paise | null;
  seller_name: string;
  seller_contact: string;
  invoice_number: string;
  warranty_provider: string;
  warranty_type: WarrantyType;
  warranty_start: IsoDate | null;
  warranty_months: number | null;
  warranty_expiry: IsoDate | null;
  coverage: string;
  support_phone: string;
  support_email: string;
  support_url: string;
  notes: string;
  /** Days before expiry to remind (0 = on the expiry date). */
  reminder_days: number[];
  reminders_on: boolean;
}

/** Extra cover bought later (extended warranty, AMC, protection plan). */
export interface WarrantyCoverage extends Owned {
  product_id: Uuid;
  provider: string;
  cover_type: 'extended' | 'amc' | 'protection' | 'other';
  plan_number: string;
  start_date: IsoDate;
  expiry_date: IsoDate;
  cost: Paise | null;
  coverage: string;
}

export type WarrantyDocRole = 'invoice' | 'warranty_card' | 'guarantee_card' | 'extended_warranty' | 'receipt' | 'service_receipt' | 'amc' | 'manual' | 'other';

export interface WarrantyDocument extends Owned {
  product_id: Uuid;
  document_id: Uuid;
  doc_role: WarrantyDocRole;
}

export interface WarrantyService extends Owned {
  product_id: Uuid;
  service_date: IsoDate;
  description: string;
  service_center: string;
  cost: Paise;
  under_warranty: boolean;
}

export type ClaimStatus = 'open' | 'in_progress' | 'approved' | 'rejected' | 'closed';

export interface WarrantyClaim extends Owned {
  product_id: Uuid;
  claim_date: IsoDate;
  issue: string;
  claim_number: string;
  status: ClaimStatus;
  resolution: string;
  resolved_on: IsoDate | null;
}

// ---------------------------------------------------------------- Personal Vault

export type VaultRelationship = 'self' | 'spouse' | 'child' | 'parent' | 'sibling' | 'grandparent' | 'other';

/** The user ("self") or a family member, with optional personal information. */
export interface VaultPerson extends Owned {
  display_name: string;
  relationship: VaultRelationship;
  full_name: string;
  date_of_birth: IsoDate | null;
  gender: '' | 'female' | 'male' | 'other' | 'undisclosed';
  blood_group: '' | 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';
  email: string;
  phone: string;
  permanent_address: string;
  current_address: string;
  emergency_name: string;
  emergency_phone: string;
  nationality: string;
}

export interface VaultCategory extends Owned {
  name: string;
  icon: string;
}

export interface VaultTag extends Owned {
  name: string;
}

export type VaultCategoryKey = 'identity' | 'education' | 'property' | 'vehicle' | 'financial' | 'other';
export type VaultEntityType = 'property' | 'vehicle' | 'qualification' | 'other';

/** A property, vehicle or qualification that groups several documents. */
export interface VaultEntity extends Owned {
  entity_type: VaultEntityType;
  title: string;
  person_id: Uuid | null;
  details: Record<string, string>;
  notes: string;
}

/** An index card for one document. The file itself stays where the user keeps it. */
export interface VaultDocument extends Owned {
  category: VaultCategoryKey;
  doc_type: string;
  custom_category_id: Uuid | null;
  person_id: Uuid | null;
  entity_id: Uuid | null;
  title: string;
  description: string;
  /** Only the last 4 characters of the document number. */
  number_last4: string | null;
  issuing_authority: string;
  issue_date: IsoDate | null;
  expiry_date: IsoDate | null;
  renewal_months: number | null;
  notes: string;
  is_favourite: boolean;
  is_important: boolean;
  reminders_on: boolean;
  reminder_days: number[];
  last_accessed_at: IsoDateTime | null;
}

export type VaultSourceType = 'device' | 'cloud' | 'web';
export type VaultProvider = 'gallery' | 'files' | 'downloads' | 'camera' | 'google_drive' | 'onedrive' | 'dropbox' | 'other_provider' | 'web';
export type VaultSourceStatus = 'available' | 'permission_required' | 'unavailable' | 'provider_disconnected' | 'invalid' | 'not_verified';

/**
 * Where one file of a document lives. For `device` sources the Android content URI is kept only
 * on that phone (encrypted), never in this row.
 */
export interface VaultSource extends Owned {
  document_id: Uuid;
  source_type: VaultSourceType;
  provider: VaultProvider;
  label: string;
  device_id: string | null;
  device_label: string;
  web_url: string | null;
  provider_file_id: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number | null;
  permission_status: VaultSourceStatus;
  last_verified_at: IsoDateTime | null;
  last_accessed_at: IsoDateTime | null;
}

export interface VaultDocumentTag extends Owned {
  document_id: Uuid;
  tag_id: Uuid;
}

export type TileColor = 'blue' | 'green' | 'orange' | 'red' | 'violet' | 'amber' | 'teal';

// ---------------------------------------------------------------- Notes

/** A note's background / colour label. */
export type NoteColor = 'default' | TileColor;
export type NoteFolderKind = 'folder' | 'category';

/** A user-made folder or category for notes. */
export interface NoteFolder extends Owned {
  kind: NoteFolderKind;
  name: string;
  color: TileColor;
}

export interface Note extends Owned {
  title: string;
  /** Sanitised HTML. */
  content: string;
  folder_id: Uuid | null;
  category_id: Uuid | null;
  tags: string[];
  color: NoteColor;
  is_pinned: boolean;
  is_favorite: boolean;
  is_archived: boolean;
  /** Set while the note is in Trash. */
  trashed_at: IsoDateTime | null;
  reminder_at: IsoDateTime | null;
  last_viewed_at: IsoDateTime | null;
  /** When the title or text last changed ("Last modified"). */
  edited_at: IsoDateTime;
}

/** A file attached to a note (the file itself is a `documents` row). */
export interface NoteAttachment extends Owned {
  note_id: Uuid;
  document_id: Uuid;
}

// ---------------------------------------------------------------- Smart Links

export type SmartLinkSource = 'drive' | 'gmail' | 'sms' | 'whatsapp' | 'website' | 'document';

export interface SmartLinkCategory extends Owned {
  name: string;
  icon: string;
  color: TileColor;
  sort_order: number;
}

export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskCategory = 'personal' | 'work' | 'home' | 'shopping' | 'health' | 'finance' | 'study' | 'family' | 'other';

/** A to-do. A repeating task is one row whose due_date moves on when it is ticked off. */
export interface Task extends Owned {
  title: string;
  notes: string;
  priority: TaskPriority;
  category: TaskCategory;
  /** Null: no date ("Someday"). */
  due_date: IsoDate | null;
  /** "HH:MM", only with a due date. */
  due_time: string | null;
  recurrence: EventRecurrence;
  repeat_interval: number;
  repeat_weekdays: number[];
  /** First date of the repeat rule. */
  repeat_start: IsoDate | null;
  repeat_until: IsoDate | null;
  reminders_on: boolean;
  remind_before_min: number;
  /** Set when a one-time task is done, or a repeating task has no dates left. */
  completed_at: IsoDateTime | null;
}

/** One time a task (or one occurrence of a repeating task) was ticked off: the history. */
export interface TaskCompletion extends Owned {
  task_id: Uuid;
  occurrence_date: IsoDate | null;
  title: string;
  completed_at: IsoDateTime;
}

/** A saved reference (URL, ids, pasted text) to a Drive file, email, message, website or document. */
export interface SmartLink extends Owned {
  title: string;
  source_type: SmartLinkSource;
  original_url: string | null;
  /** Drive file / folder id, Gmail message id... */
  external_reference_id: string | null;
  mime_type: string | null;
  description: string;
  category_id: Uuid | null;
  tags: string[];
  sender_name: string | null;
  contact_name: string | null;
  message_content: string | null;
  notes: string;
  icon: string | null;
  document_date: IsoDate | null;
  expiry_date: IsoDate | null;
  /** Days before the expiry date to remind (e.g. 30, 7, 1). */
  reminder_days: number[];
  reminders_on: boolean;
  /** Earlier expiry dates, kept when the document is renewed. */
  expiry_history: IsoDate[];
  is_favorite: boolean;
  is_important: boolean;
  is_pinned: boolean;
  /** Position on Home → My Quick Access; null when not shown there. */
  quick_access_order: number | null;
  last_accessed_at: IsoDateTime | null;
  access_count: number;
}

// ---------------------------------------------------------------- finance manager

export type PayMode = 'cash' | 'bank' | 'upi' | 'other';

export interface ChitFund extends Owned {
  name: string;
  organizer: string;
  chit_value: Paise;
  months: number;
  installment: Paise;
  start_date: IsoDate;
  end_date: IsoDate;
  /** Day of the month each installment is due. */
  due_day: number;
  members: number;
  my_member_no: number | null;
  /** The month the user took the chit (auction / lucky draw), and what they received. */
  payout_month: number | null;
  payout_amount: Paise | null;
  payout_date: IsoDate | null;
  auction_notes: string;
  notes: string;
  /** Days before the due date to remind (0 = on the day). */
  remind_days: number[];
  reminders_on: boolean;
  closed: boolean;
}

export interface ChitInstallment extends Owned {
  chit_id: Uuid;
  month_no: number;
  due_date: IsoDate;
  /** Due this month after the auction dividend. */
  amount_due: Paise;
  dividend: Paise;
  paid_amount: Paise;
  paid_on: IsoDate | null;
  payment_mode: PayMode | null;
  reference: string | null;
  notes: string;
  /** The bank account / card it was paid from (null = cash or not given). */
  bank_account_id?: Uuid | null;
  /** The Finance transaction for this payment (created by the app, or a matching bank-SMS one). */
  transaction_id?: Uuid | null;
}

export type LendingKind = 'lent' | 'borrowed';
export type InterestMethod = 'simple' | 'compound' | 'flat' | 'reducing';
export type InterestFrequency = 'daily' | 'monthly' | 'yearly';
export type LendingSchedule = 'one_time' | 'monthly_interest' | 'emi';

export interface LendingRecord extends Owned {
  kind: LendingKind;
  person_name: string;
  mobile: string | null;
  principal: Paise;
  /** Rate per `frequency` period, in basis points (2% a month = 200). */
  rate_bps: number;
  method: InterestMethod;
  frequency: InterestFrequency;
  start_date: IsoDate;
  due_date: IsoDate | null;
  schedule: LendingSchedule;
  tenure_months: number | null;
  notes: string;
  reminders_on: boolean;
  closed_on: IsoDate | null;
}

export interface LendingRateChange extends Owned {
  record_id: Uuid;
  effective_date: IsoDate;
  rate_bps: number;
  note: string;
}

export interface LendingPayment extends Owned {
  record_id: Uuid;
  kind: 'payment' | 'disbursement';
  paid_on: IsoDate;
  amount: Paise;
  principal_part: Paise;
  interest_part: Paise;
  method: PayMode;
  principal_after: Paise | null;
  interest_pending_after: Paise | null;
  /** UPI / bank reference, printed on the customer's receipt. */
  reference?: string;
  notes: string;
  /** The bank account / card the money went from or into (null = cash or not given). */
  bank_account_id?: Uuid | null;
  /** The Finance transaction for this payment (created by the app, or a matching bank-SMS one). */
  transaction_id?: Uuid | null;
}

export type InterestAccountType = 'savings' | 'fd' | 'rd' | 'other';
export type CreditFrequency = 'daily' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'maturity';

export interface InterestAccount extends Owned {
  institution: string;
  nickname: string;
  account_type: InterestAccountType;
  preset: 'slice' | null;
  bank_account_id: Uuid | null;
  opening_balance: Paise;
  opening_date: IsoDate;
  /** Annual rate in basis points (7% = 700). */
  rate_bps: number;
  day_basis: 360 | 365 | 366;
  calc_method: 'daily_balance' | 'fixed_daily';
  fixed_daily: Paise | null;
  credit_frequency: CreditFrequency;
  maturity_date: IsoDate | null;
  monthly_deposit: Paise | null;
  notes: string;
  reminders_on: boolean;
}

export type InterestEntryKind = 'credit' | 'accrual' | 'deposit' | 'withdrawal' | 'balance';

export interface BankInterestEntry extends Owned {
  account_id: Uuid;
  entry_date: IsoDate;
  kind: InterestEntryKind;
  amount: Paise;
  opening_balance: Paise | null;
  closing_balance: Paise | null;
  notes: string;
}

export type FinanceEntity = 'transaction' | 'chit_fund' | 'chit_installment' | 'lending_record' | 'lending_payment' | 'interest_entry' | 'calendar_event' | 'bill' | 'bill_payment' | 'chit_group' | 'chit_result';

export interface FinanceAttachment extends Owned {
  entity_type: FinanceEntity;
  entity_id: Uuid;
  document_id: Uuid;
}

/** One change to a finance record, written by the database (read-only). */
export interface FinanceAuditEntry {
  id: number;
  user_id: Uuid;
  table_name: string;
  row_id: Uuid;
  action: 'insert' | 'update' | 'delete';
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
  at: IsoDateTime;
}

export type EventCategory =
  | 'birthday'
  | 'anniversary'
  | 'wedding'
  | 'engagement'
  | 'family'
  | 'personal'
  | 'office'
  | 'festival'
  | 'holiday'
  | 'travel'
  | 'medical'
  | 'school'
  | 'other';
export type EventRecurrence = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
/** Set by the user; upcoming / past are worked out from the date. */
export type EventStatus = 'completed' | 'missed' | 'cancelled';

/** A calendar event, or a recurring series (the rule; occurrences are worked out from it). */
export interface CalendarEventRow extends Owned {
  category: EventCategory;
  title: string;
  start_date: IsoDate;
  end_date: IsoDate | null;
  all_day: boolean;
  /** 'HH:MM' */
  start_time: string | null;
  end_time: string | null;
  description: string;
  location: string;
  contact_name: string;
  contact_phone: string | null;
  notes: string;
  person_name: string;
  person2_name: string;
  relationship: string;
  year_known: boolean;
  recurrence: EventRecurrence;
  repeat_interval: number;
  /** 0 = Sunday … 6 = Saturday (weekly only; empty = the start date's weekday). */
  repeat_weekdays: number[];
  repeat_until: IsoDate | null;
  repeat_count: number | null;
  status: EventStatus | null;
  reminders_on: boolean;
  remind_days: number[];
  remind_time: string;
  /** The series this one continues ("this and future" edits). */
  series_id: Uuid | null;
}

/** What happened to one occurrence of an event (keyed by its original date). */
export interface CalendarEventException extends Owned {
  event_id: Uuid;
  occurrence_date: IsoDate;
  status: EventStatus | null;
  moved_to: IsoDate | null;
  title: string | null;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  notes: string | null;
}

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
  bill_categories: BillCategory;
  recurring_bill_templates: BillTemplate;
  bill_daily_entries: BillDailyEntry;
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
  warranty_products: WarrantyProduct;
  warranty_coverages: WarrantyCoverage;
  warranty_documents: WarrantyDocument;
  warranty_service_history: WarrantyService;
  warranty_claims: WarrantyClaim;
  vault_persons: VaultPerson;
  vault_categories: VaultCategory;
  vault_tags: VaultTag;
  vault_entities: VaultEntity;
  vault_documents: VaultDocument;
  vault_document_sources: VaultSource;
  vault_document_tags: VaultDocumentTag;
  note_folders: NoteFolder;
  notes: Note;
  note_attachments: NoteAttachment;
  chit_funds: ChitFund;
  chit_installments: ChitInstallment;
  lending_records: LendingRecord;
  lending_rate_changes: LendingRateChange;
  lending_payments: LendingPayment;
  interest_accounts: InterestAccount;
  bank_interest_entries: BankInterestEntry;
  finance_attachments: FinanceAttachment;
  calendar_events: CalendarEventRow;
  calendar_event_exceptions: CalendarEventException;
  smart_link_categories: SmartLinkCategory;
  smart_links: SmartLink;
  tasks: Task;
  task_completions: TaskCompletion;
  card_emis: CardEmi;
  rental_properties: RentalProperty;
  rental_units: RentalUnit;
  rental_tenants: RentalTenant;
  rental_agreements: RentalAgreement;
  rental_rent_revisions: RentRevision;
  rental_agreement_tenants: AgreementTenant;
  rental_rent_dues: RentDue;
  rental_payments: RentPayment;
  rental_payment_allocations: PaymentAllocation;
  rental_audit_log: RentalAuditEntry;
  medicine_categories: MedicineCategory;
  medicine_master: Medicine;
  medicine_sources: MedicineSource;
  user_medicine_inventory: MedicineStock;
  medicine_reminders: MedicineReminder;
}

export type TableName = keyof Tables;
export type Row<K extends TableName> = Tables[K];
export type NewRow<K extends TableName> = Omit<Tables[K], 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'>;
