import { BillType, LoanType, MessageCategorySlug, PolicyType, TileColor } from '../models/domain';

export interface CategoryMeta {
  label: string;
  icon: string;
  color: TileColor;
  hint?: string;
}

/** Message categories in the order the Messages screen lists them. */
export const MESSAGE_CATEGORIES: Record<MessageCategorySlug, CategoryMeta> = {
  important: { label: 'Important', icon: 'mail-outline', color: 'blue' },
  otp: { label: 'OTP', icon: 'lock-closed-outline', color: 'green', hint: 'Auto delete in 2 days' },
  banking: { label: 'Banking', icon: 'business-outline', color: 'blue' },
  transactions: { label: 'Transactions', icon: 'swap-horizontal-outline', color: 'orange' },
  income: { label: 'Income', icon: 'arrow-down-circle-outline', color: 'green' },
  expenses: { label: 'Expenses', icon: 'arrow-up-circle-outline', color: 'red' },
  bills: { label: 'Bills', icon: 'document-text-outline', color: 'teal' },
  refunds: { label: 'Refunds', icon: 'return-down-back-outline', color: 'green' },
  insurance: { label: 'Insurance', icon: 'shield-checkmark-outline', color: 'violet' },
  loans: { label: 'Loans', icon: 'home-outline', color: 'amber' },
  subscriptions: { label: 'Subscriptions', icon: 'repeat-outline', color: 'violet' },
  shopping: { label: 'Shopping', icon: 'cart-outline', color: 'red' },
  personal: { label: 'Personal', icon: 'person-outline', color: 'blue' },
  spam: { label: 'Spam', icon: 'warning-outline', color: 'amber' },
  uncategorized: { label: 'Uncategorized', icon: 'help-circle-outline', color: 'teal' },
};

export const MESSAGE_CATEGORY_ORDER = Object.keys(MESSAGE_CATEGORIES) as MessageCategorySlug[];

export const BILL_TYPES: Record<BillType, CategoryMeta> = {
  electricity: { label: 'Electricity', icon: 'flash', color: 'amber' },
  water: { label: 'Water', icon: 'water-outline', color: 'blue' },
  gas: { label: 'Gas', icon: 'flame-outline', color: 'orange' },
  internet: { label: 'Internet', icon: 'wifi', color: 'blue' },
  mobile_prepaid: { label: 'Mobile Recharge', icon: 'phone-portrait-outline', color: 'blue' },
  mobile_postpaid: { label: 'Mobile Postpaid', icon: 'phone-portrait-outline', color: 'blue' },
  dth: { label: 'DTH', icon: 'tv-outline', color: 'violet' },
  rent: { label: 'Rent', icon: 'home-outline', color: 'teal' },
  maintenance: { label: 'Maintenance', icon: 'construct-outline', color: 'teal' },
  credit_card: { label: 'Credit Card', icon: 'card-outline', color: 'violet' },
  education: { label: 'Education Fees', icon: 'school-outline', color: 'green' },
  other: { label: 'Other', icon: 'receipt-outline', color: 'orange' },
};

export const POLICY_TYPES: Record<PolicyType, CategoryMeta> = {
  health: { label: 'Health', icon: 'shield-checkmark', color: 'blue' },
  life: { label: 'Life', icon: 'heart-outline', color: 'red' },
  term: { label: 'Term', icon: 'umbrella-outline', color: 'violet' },
  vehicle: { label: 'Vehicle', icon: 'car-sport', color: 'blue' },
  lic: { label: 'LIC', icon: 'ribbon-outline', color: 'amber' },
  general: { label: 'General', icon: 'shield-outline', color: 'teal' },
};

export const LOAN_TYPES: Record<LoanType, CategoryMeta> = {
  home: { label: 'Home Loan', icon: 'home', color: 'blue' },
  property: { label: 'Loan Against Property', icon: 'business-outline', color: 'teal' },
  insurance: { label: 'Insurance Loan', icon: 'shield-checkmark-outline', color: 'violet' },
  personal: { label: 'Personal Loan', icon: 'person-outline', color: 'violet' },
  vehicle: { label: 'Vehicle Loan', icon: 'car-outline', color: 'teal' },
  education: { label: 'Education Loan', icon: 'school-outline', color: 'green' },
  gold: { label: 'Gold Loan', icon: 'diamond-outline', color: 'amber' },
  other: { label: 'Loan', icon: 'cash-outline', color: 'orange' },
};
