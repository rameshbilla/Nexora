/**
 * Trip Expenses domain types. They mirror the tables in
 * supabase/migrations/20261201000010_trips.sql. Every amount is an integer number of
 * minor units (paise for INR); `*_base` amounts are in the trip's base currency.
 */
import { IsoDate, IsoDateTime, Uuid } from './domain';

export type TripStatus = 'upcoming' | 'ongoing' | 'completed' | 'archived';
export type TripRole = 'admin' | 'member' | 'guest';
export type TripMemberStatus = 'invited' | 'active' | 'removed';
export type SplitMethod = 'equal' | 'exact' | 'percent' | 'shares';
export type PaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer' | 'other';
export type PayerStatus = 'paid' | 'pending';
export type SettlementStatus = 'pending' | 'completed' | 'disputed' | 'cancelled';
export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export type TripCategory =
  | 'accommodation'
  | 'food'
  | 'transport'
  | 'travel_tickets'
  | 'fuel'
  | 'shopping'
  | 'activities'
  | 'tickets'
  | 'groceries'
  | 'medical'
  | 'other';

interface Stamped {
  id: Uuid;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

export interface Trip extends Stamped {
  name: string;
  destination: string;
  description: string;
  start_date: IsoDate;
  end_date: IsoDate;
  cover_path: string | null;
  base_currency: string;
  budget: number | null;
  status: TripStatus;
  created_by: Uuid;
  updated_by: Uuid | null;
  version: number;
  deleted_at: IsoDateTime | null;
}

export interface TripMember extends Stamped {
  trip_id: Uuid;
  user_id: Uuid | null;
  display_name: string;
  phone: string | null;
  email: string | null;
  avatar_path: string | null;
  role: TripRole;
  status: TripMemberStatus;
  /** Position used for deterministic rounding tie-breaks. */
  sort_order: number;
  joined_at: IsoDateTime | null;
  removed_at: IsoDateTime | null;
  created_by: Uuid;
}

export interface TripInvitation extends Stamped {
  trip_id: Uuid;
  member_id: Uuid;
  email: string | null;
  phone: string | null;
  status: InvitationStatus;
  expires_at: IsoDateTime;
  invited_by: Uuid;
}

export interface TripExpensePayer {
  id: Uuid;
  expense_id: Uuid;
  member_id: Uuid;
  /** In the expense's original currency. */
  amount: number;
  /** Converted to the trip base currency. */
  amount_base: number;
  status: PayerStatus;
  paid_at: IsoDateTime | null;
  method: PaymentMethod;
  reference: string | null;
}

export interface TripExpenseSplit {
  id: Uuid;
  expense_id: Uuid;
  member_id: Uuid;
  /** Method input: exact minor units, percent in basis points (100.00% = 10000) or shares ×100. */
  input: number | null;
  share_base: number;
}

export interface TripExpense extends Stamped {
  trip_id: Uuid;
  title: string;
  category: TripCategory;
  notes: string;
  spent_at: IsoDateTime;
  location: string | null;
  currency: string;
  amount: number;
  /** Units of base currency per 1 unit of `currency`, as a decimal string. "1" when same currency. */
  fx_rate: string;
  fx_at: IsoDateTime | null;
  amount_base: number;
  split_method: SplitMethod;
  reference: string | null;
  idempotency_key: Uuid;
  version: number;
  created_by: Uuid;
  updated_by: Uuid | null;
  deleted_at: IsoDateTime | null;
  payers: TripExpensePayer[];
  splits: TripExpenseSplit[];
}

export interface TripSettlement extends Stamped {
  trip_id: Uuid;
  from_member_id: Uuid;
  to_member_id: Uuid;
  currency: string;
  amount: number;
  fx_rate: string;
  amount_base: number;
  method: PaymentMethod;
  paid_at: IsoDateTime;
  reference: string | null;
  proof_path: string | null;
  status: SettlementStatus;
  note: string;
  reverses_id: Uuid | null;
  idempotency_key: Uuid;
  created_by: Uuid;
}

export interface TripSettlementEvent {
  id: Uuid;
  settlement_id: Uuid;
  from_status: SettlementStatus | null;
  to_status: SettlementStatus;
  note: string;
  actor_id: Uuid | null;
  created_at: IsoDateTime;
}

export interface TripReceipt {
  id: Uuid;
  trip_id: Uuid;
  expense_id: Uuid | null;
  settlement_id: Uuid | null;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  created_by: Uuid;
  created_at: IsoDateTime;
}

export interface TripActivity {
  id: number;
  trip_id: Uuid;
  actor_id: Uuid | null;
  actor_name: string;
  action: string;
  entity_type: 'trip' | 'member' | 'expense' | 'settlement' | 'budget';
  entity_id: Uuid | null;
  summary: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: IsoDateTime;
}

export interface TripBudget extends Stamped {
  trip_id: Uuid;
  category: TripCategory | null;
  amount: number;
}

export const TRIP_CATEGORIES: { value: TripCategory; label: string; icon: string; color: string }[] = [
  { value: 'accommodation', label: 'Hotel / Accommodation', icon: 'bed-outline', color: 'violet' },
  { value: 'food', label: 'Food & Restaurants', icon: 'restaurant-outline', color: 'orange' },
  { value: 'transport', label: 'Transportation', icon: 'car-outline', color: 'blue' },
  { value: 'travel_tickets', label: 'Flight / Train / Bus', icon: 'airplane-outline', color: 'teal' },
  { value: 'fuel', label: 'Fuel', icon: 'flame-outline', color: 'amber' },
  { value: 'shopping', label: 'Shopping', icon: 'bag-handle-outline', color: 'red' },
  { value: 'activities', label: 'Activities & Entertainment', icon: 'happy-outline', color: 'green' },
  { value: 'tickets', label: 'Tickets', icon: 'ticket-outline', color: 'violet' },
  { value: 'groceries', label: 'Groceries', icon: 'cart-outline', color: 'green' },
  { value: 'medical', label: 'Medical', icon: 'medkit-outline', color: 'red' },
  { value: 'other', label: 'Other', icon: 'ellipsis-horizontal-circle-outline', color: 'blue' },
];

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
];
