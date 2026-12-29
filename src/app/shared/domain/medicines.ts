import { DosageForm, IsoDate, Medicine, MedicineReminder, MedicineSource, MedicineSourceType, MedicineStock, TileColor, VaultPerson } from '../models/domain';
import { DueEvent } from './calendar-events';
import { addDaysIso, diffDays } from './day-math';
import { reminderDedupeKey } from './dedupe';
import { ReminderDraft } from './reminders';

/**
 * Medicine Manager rules (pure). Everything shown comes from what the user saved: nothing here
 * adds medical facts, suggests a medicine or works out a dose. Missing information is reported as
 * missing, never as "safe".
 */

const CAT = (n: string) => `6d656400-0000-4000-8000-0000000000${n}`;

/** Built-in categories. The ids match migration 0040, so names also show offline. */
export const MEDICINE_CATEGORIES: ReadonlyArray<{ id: string; name: string; icon: string; color: TileColor }> = [
  { id: CAT('01'), name: 'Fever', icon: 'flame-outline', color: 'red' },
  { id: CAT('02'), name: 'Pain Relief', icon: 'flash-outline', color: 'orange' },
  { id: CAT('03'), name: 'Cold and Cough', icon: 'snow-outline', color: 'blue' },
  { id: CAT('04'), name: 'Allergy', icon: 'rose', color: 'violet' },
  { id: CAT('05'), name: 'Digestive Health', icon: 'restaurant-outline', color: 'amber' },
  { id: CAT('06'), name: 'Skin Care', icon: 'body', color: 'teal' },
  { id: CAT('07'), name: 'First Aid', icon: 'medkit-outline', color: 'red' },
  { id: CAT('08'), name: 'Vitamins and Supplements', icon: 'sunny-outline', color: 'amber' },
  { id: CAT('09'), name: 'Antibiotics', icon: 'shield-half-outline', color: 'violet' },
  { id: CAT('0a'), name: 'Prescription Medicines', icon: 'document-text-outline', color: 'blue' },
  { id: CAT('0b'), name: 'Other', icon: 'grid-outline', color: 'teal' },
];
export const ANTIBIOTICS_ID = CAT('09');
export const PRESCRIPTION_ID = CAT('0a');

export const DOSAGE_FORMS: ReadonlyArray<[DosageForm, string]> = [
  ['tablet', 'Tablet'], ['capsule', 'Capsule'], ['syrup', 'Syrup'], ['suspension', 'Suspension'], ['drops', 'Drops'], ['cream', 'Cream'], ['ointment', 'Ointment'], ['gel', 'Gel'],
  ['lotion', 'Lotion'], ['injection', 'Injection'], ['inhaler', 'Inhaler'], ['spray', 'Spray'], ['powder', 'Powder'], ['patch', 'Patch'], ['suppository', 'Suppository'], ['other', 'Other'],
];

/** `trusted`: checking a record against this kind of source can mark it verified. */
export const SOURCE_TYPES: Record<MedicineSourceType, { label: string; hint: string; trusted: boolean }> = {
  label: { label: 'Official medicine label', hint: 'The pack, strip or leaflet', trusted: true },
  cdsco: { label: 'CDSCO', hint: 'Central Drugs Standard Control Organisation (cdsco.gov.in)', trusted: true },
  government: { label: 'Government health resource', hint: 'A ministry or public health website', trusted: true },
  manufacturer: { label: 'Manufacturer', hint: 'Prescribing information from the maker', trusted: true },
  reference: { label: 'Medical reference', hint: 'A pharmacopoeia, formulary or your doctor / pharmacist', trusted: true },
  other: { label: 'Other', hint: 'Kept for your reference; does not count as verification', trusted: false },
};

export const REMINDER_LEADS = [90, 60, 30, 15, 7, 1, 0] as const;
export const DEFAULT_LEADS: readonly number[] = [30, 7, 0];
export const EXPIRING_SOON_DAYS = 30;
/** After this many days a check is old and the record asks for a new one. */
export const RECHECK_DAYS = 365;

export const DISCLAIMER = 'Information only, from your own saved records. Not medical advice. Ask a doctor or pharmacist before taking any medicine.';

// ------------------------------------------------------------------------------ prescription, age, antibiotics

export type RxState = 'required' | 'not_required' | 'unknown';

/** Any sign that a prescription is needed wins over an OTC mark. */
export function rxState(m: Medicine): RxState {
  if (['H', 'H1', 'X'].includes(m.drug_schedule) || m.prescription_required === 'yes' || m.otc_status === 'not_otc' || m.category_id === PRESCRIPTION_ID) return 'required';
  return m.prescription_required === 'no' ? 'not_required' : 'unknown';
}

/** Recorded as sold without a prescription (and nothing on the record says otherwise). */
export function isOtc(m: Medicine): boolean {
  return m.otc_status === 'otc' && rxState(m) !== 'required';
}

/** Common antibiotic names, used only to show a caution. Not a complete list. */
const ANTIBIOTIC = /\b(\w*(?:cillin|mycin|micin|floxacin|cycline|penem)|cef\w{3,}|ceph\w{3,}|metronidazole|tinidazole|ornidazole|linezolid|nitrofurantoin|co-?trimoxazole|sulfamethoxazole|chloramphenicol|antibiotics?)\b/i;

export function isAntibiotic(m: Medicine): boolean {
  return m.category_id === ANTIBIOTICS_ID || ANTIBIOTIC.test(`${m.medicine_name} ${m.generic_name} ${m.active_ingredients}`);
}

const yearsText = (n: number) => (n < 2 && n > 0 ? `${Math.round(n * 12)} months` : `${+n.toFixed(2)} years`);

/** "Not for under 12 years", "12 to 60 years"; null when no age limit is recorded. */
export function ageLabel(m: Medicine): string | null {
  const lo = m.min_age ? m.min_age : null;
  if (lo !== null && m.max_age !== null) return `Only for ${yearsText(lo)} to ${yearsText(m.max_age)}`;
  if (lo !== null) return `Not for under ${yearsText(lo)}`;
  if (m.max_age !== null) return `Not for over ${yearsText(m.max_age)}`;
  return m.age_restrictions.trim() ? 'Age restriction recorded' : null;
}

export const isAgeRestricted = (m: Medicine) => ageLabel(m) !== null;

const CHILD_TEXT = /\b(child|children|kids?|infants?|bab(?:y|ies)|toddlers?|newborns?|paediatric|pediatric|adults? only|under \d+|below \d+)\b|పిల్లల|శిశు|చిన్నారు/i;

/** The record itself limits use by some children (adults-only, a minimum age, or a written note). */
export function isRestrictedForChildren(m: Medicine): boolean {
  return (m.min_age !== null && m.min_age > 0) || CHILD_TEXT.test(m.age_restrictions) || CHILD_TEXT.test(m.contraindications);
}

export function hasAgeInfo(m: Medicine): boolean {
  return m.min_age !== null || m.max_age !== null || !!m.age_restrictions.trim();
}

export function ageOn(dob: IsoDate, today: IsoDate): number {
  return Math.max(0, diffDays(dob, today) / 365.25);
}

/** Why a medicine does not fit a family member's age; null when nothing recorded conflicts. */
export function ageConflict(m: Medicine, p: Pick<VaultPerson, 'display_name' | 'date_of_birth'> | null | undefined, today: IsoDate): string | null {
  if (!p?.date_of_birth) return null;
  const age = ageOn(p.date_of_birth, today);
  if ((m.min_age !== null && age < m.min_age) || (m.max_age !== null && age >= m.max_age + 1)) return `${p.display_name} is ${yearsText(age < 2 ? age : Math.floor(age))} old. ${ageLabel(m)}.`;
  return null;
}

// ------------------------------------------------------------------------------ warnings and gaps

export type WarnTone = 'bad' | 'warn' | 'info';
export interface MedicineWarning {
  tone: WarnTone;
  /** Short badge. */
  label: string;
  text: string;
}

/** Everything on the record that deserves attention, most important first. */
export function warningsFor(m: Medicine): MedicineWarning[] {
  const out: MedicineWarning[] = [];
  const rx = rxState(m);
  if (rx === 'required') out.push({ tone: 'bad', label: 'Prescription only', text: `Take only if a doctor has prescribed it for you${m.drug_schedule ? ` (Schedule ${m.drug_schedule})` : ''}.` });
  if (isAntibiotic(m)) out.push({ tone: 'bad', label: 'Antibiotic', text: 'Antibiotics are not for self-medication. Use only when a doctor prescribes them for this illness.' });
  const age = ageLabel(m);
  if (age) out.push({ tone: 'warn', label: age, text: m.age_restrictions.trim() || `${age}. Ask a doctor before giving it to anyone outside this age range.` });
  if (m.contraindications.trim()) out.push({ tone: 'warn', label: 'Contraindications', text: m.contraindications.trim() });
  if (m.allergy_warnings.trim()) out.push({ tone: 'warn', label: 'Allergy warning', text: m.allergy_warnings.trim() });
  if (m.drug_interactions.trim()) out.push({ tone: 'warn', label: 'Interactions', text: m.drug_interactions.trim() });
  if (m.pregnancy_warnings.trim()) out.push({ tone: 'warn', label: 'Pregnancy', text: m.pregnancy_warnings.trim() });
  if (rx === 'unknown') out.push({ tone: 'info', label: 'Prescription: not recorded', text: 'Nobody has recorded whether this needs a prescription. Check the pack or ask a pharmacist.' });
  return out;
}

/** Safety information the record does not have. */
export function missingInfo(m: Medicine): string[] {
  const out: string[] = [];
  if (!m.active_ingredients.trim() && !m.generic_name.trim()) out.push('active ingredients');
  if (!m.uses.trim()) out.push('uses');
  if (!hasAgeInfo(m)) out.push('age limits');
  if (rxState(m) === 'unknown') out.push('prescription need');
  if (!m.contraindications.trim()) out.push('contraindications');
  if (!m.side_effects.trim()) out.push('side effects');
  if (!m.drug_interactions.trim()) out.push('interactions');
  if (!m.pregnancy_warnings.trim()) out.push('pregnancy warnings');
  return out;
}

// ------------------------------------------------------------------------------ verification

export interface Verification {
  state: 'verified' | 'needs_recheck' | 'unverified';
  label: string;
  /** "CDSCO · checked 12 Dec 2026 by Ramesh" */
  source: MedicineSource | null;
}

export function latestCheck(sources: readonly MedicineSource[], medicineId: string): MedicineSource | null {
  return (
    sources
      .filter((s) => s.medicine_id === medicineId && !s.deleted_at && s.verification_status === 'verified' && s.verified_date && SOURCE_TYPES[s.source_type].trusted)
      .sort((a, b) => b.verified_date!.localeCompare(a.verified_date!) || b.created_at.localeCompare(a.created_at))[0] ?? null
  );
}

/** What the app may claim about a record: "checked by the user against a named source", and how old that is. */
export function verificationOf(m: Medicine, sources: readonly MedicineSource[], today: IsoDate): Verification {
  const source = latestCheck(sources, m.id);
  if (!source || m.verification_status === 'unverified') return { state: 'unverified', label: 'Unverified · entered by you', source: null };
  if (m.verification_status === 'needs_recheck') return { state: 'needs_recheck', label: 'Changed since it was checked', source };
  if (diffDays(source.verified_date!, today) > RECHECK_DAYS) return { state: 'needs_recheck', label: 'Checked over a year ago', source };
  return { state: 'verified', label: 'Checked against source', source };
}

/** Editing any of these makes an earlier check out of date (same list as the database trigger). */
export const FACT_FIELDS = [
  'medicine_name', 'generic_name', 'active_ingredients', 'strength', 'dosage_form', 'uses', 'age_restrictions', 'min_age', 'max_age', 'side_effects', 'contraindications', 'allergy_warnings',
  'pregnancy_warnings', 'drug_interactions', 'prescription_required', 'otc_status', 'drug_schedule', 'storage_instructions',
] as const satisfies readonly (keyof Medicine)[];

export function factsChanged(before: Medicine, patch: Partial<Medicine>): boolean {
  return FACT_FIELDS.some((k) => k in patch && patch[k] !== before[k]);
}

// ------------------------------------------------------------------------------ cabinet

export type StockStatus = 'expired' | 'expiring' | 'ok' | 'no_date' | 'finished';
export const STOCK_LABEL: Record<StockStatus, string> = { expired: 'Expired', expiring: 'Expiring soon', ok: 'In date', no_date: 'No expiry date', finished: 'Finished' };

/** A medicine is usable up to and including its expiry date. */
export function stockStatus(s: MedicineStock, today: IsoDate): StockStatus {
  if (s.expiry_date && s.expiry_date < today) return 'expired';
  if (s.quantity <= 0) return 'finished';
  if (!s.expiry_date) return 'no_date';
  return diffDays(today, s.expiry_date) <= EXPIRING_SOON_DAYS ? 'expiring' : 'ok';
}

export function expiryText(d: IsoDate | null, today: IsoDate): string {
  if (!d) return 'No expiry date';
  const n = diffDays(today, d);
  if (n === 0) return 'Expires today';
  if (n < 0) return `Expired ${-n === 1 ? 'yesterday' : `${-n} days ago`}`;
  return n === 1 ? 'Expires tomorrow' : n <= 60 ? `Expires in ${n} days` : `Expires in ${Math.floor(n / 30)} months`;
}

export interface StockView {
  stock: MedicineStock;
  medicine: Medicine;
  person: VaultPerson | null;
  status: StockStatus;
  conflict: string | null;
}

export function stockViews(stock: readonly MedicineStock[], medicines: readonly Medicine[], persons: readonly VaultPerson[], today: IsoDate): StockView[] {
  const meds = new Map(medicines.filter((m) => !m.deleted_at && !m.archived_at).map((m) => [m.id, m]));
  const people = new Map(persons.filter((p) => !p.deleted_at).map((p) => [p.id, p]));
  return stock
    .filter((s) => !s.deleted_at && meds.has(s.medicine_id))
    .map((s) => {
      const medicine = meds.get(s.medicine_id)!;
      const person = s.family_member_id ? (people.get(s.family_member_id) ?? null) : null;
      return { stock: s, medicine, person, status: stockStatus(s, today), conflict: ageConflict(medicine, person, today) };
    })
    .sort((a, b) => (a.stock.expiry_date ?? '9999').localeCompare(b.stock.expiry_date ?? '9999') || a.medicine.medicine_name.localeCompare(b.medicine.medicine_name));
}

export type CabinetFilter = 'all' | 'active' | 'expiring' | 'expired' | 'rx' | 'otc';

export function filterStock(views: readonly StockView[], f: CabinetFilter): StockView[] {
  switch (f) {
    case 'active':
      return views.filter((v) => v.status !== 'expired' && v.status !== 'finished');
    case 'expiring':
      return views.filter((v) => v.status === 'expiring');
    case 'expired':
      return views.filter((v) => v.status === 'expired');
    case 'rx':
      return views.filter((v) => rxState(v.medicine) === 'required');
    case 'otc':
      return views.filter((v) => isOtc(v.medicine));
    default:
      return [...views];
  }
}

/** Last day of a month printed as "08/2027". */
export function monthEnd(year: number, month: number): IsoDate {
  return `${year}-${String(month).padStart(2, '0')}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`;
}

// ------------------------------------------------------------------------------ reminders and Calendar

/** Dates (today or later) to remind about an expiry date. */
export function expiryReminderDates(expiry: IsoDate | null, leads: readonly number[], on: boolean, today: IsoDate): IsoDate[] {
  if (!expiry || !on) return [];
  return [...new Set(leads.map((d) => addDaysIso(expiry, -d)))].filter((d) => d >= today).sort();
}

/**
 * Phone notifications for the cabinet. Health information stays off the lock screen: the
 * notification never names the medicine or the person.
 */
export function medicineReminderDrafts(reminders: readonly MedicineReminder[], stock: readonly MedicineStock[], medicines: readonly Medicine[], now: Date = new Date()): ReminderDraft[] {
  const live = new Set(medicines.filter((m) => !m.deleted_at && !m.archived_at).map((m) => m.id));
  const byId = new Map(stock.filter((s) => !s.deleted_at && live.has(s.medicine_id)).map((s) => [s.id, s]));
  const out: ReminderDraft[] = [];
  for (const r of reminders) {
    const s = byId.get(r.inventory_id);
    if (r.deleted_at || r.notification_status !== 'scheduled' || !s) continue;
    if (r.reminder_type === 'expiry' && (s.quantity <= 0 || !s.expiry_date || !s.reminders_on)) continue;
    const at = new Date(`${r.reminder_date}T09:00:00`);
    if (at <= now) continue;
    const due = r.reminder_type === 'expiry' ? s.expiry_date! : r.reminder_date;
    const days = diffDays(r.reminder_date, due);
    out.push({
      entity_type: 'medicine',
      entity_id: s.medicine_id,
      title: r.reminder_type === 'refill' ? 'Check your medicine stock' : days <= 0 ? 'A medicine in your cabinet expires today' : `A medicine in your cabinet expires in ${days} ${days === 1 ? 'day' : 'days'}`,
      subtitle: 'Medicine Cabinet · tap to see which one',
      amount: null,
      remind_at: at.toISOString(),
      due_date: due,
      done: false,
      dedupe_key: reminderDedupeKey(`medicine-${r.reminder_type}`, s.id, due, days),
    });
  }
  return out;
}

/** Expiry dates on the Calendar. Finished packs and archived medicines are left out. */
export function medicineDueEvents(stock: readonly MedicineStock[], medicines: readonly Medicine[], from: IsoDate, to: IsoDate, today: IsoDate): DueEvent[] {
  return stockViews(stock, medicines, [], today)
    .filter((v) => v.stock.quantity > 0 && v.stock.expiry_date && v.stock.expiry_date >= from && v.stock.expiry_date <= to)
    .map((v) => ({
      id: `med-${v.stock.id}-${v.stock.expiry_date}`,
      date: v.stock.expiry_date!,
      kind: 'medicine' as const,
      entityId: v.medicine.id,
      title: `${v.medicine.medicine_name} expires`,
      subtitle: 'Medicine Cabinet',
      amount: null,
      status: v.stock.expiry_date === today ? ('due' as const) : v.stock.expiry_date! > today ? ('upcoming' as const) : ('unknown' as const),
      paidOn: null,
      icon: 'medkit-outline',
      color: 'red' as const,
      link: `/medicines/${v.medicine.id}`,
    }));
}

/** The same events for notifications (daily summary): the medicine is not named. */
export function maskMedicineEvents(events: readonly DueEvent[]): DueEvent[] {
  return events.map((e) => (e.kind === 'medicine' ? { ...e, title: 'A medicine expires' } : e));
}
