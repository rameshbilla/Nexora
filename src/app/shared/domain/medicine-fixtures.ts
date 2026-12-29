import { Medicine, MedicineSource, MedicineStock, VaultPerson } from '../models/domain';

/** Sample records for unit tests only (invented wording, not medical information). Never imported by the app. */
const base = { user_id: 'u1', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', deleted_at: null };

export const med = (id: string, p: Partial<Medicine> = {}): Medicine => ({
  ...base, id, medicine_name: id, generic_name: '', brand_name: '', manufacturer: '', category_id: null, active_ingredients: '', strength: '', dosage_form: '', uses: '', age_restrictions: '', min_age: null, max_age: null,
  side_effects: '', contraindications: '', allergy_warnings: '', pregnancy_warnings: '', drug_interactions: '', prescription_required: 'unknown', otc_status: 'unknown', drug_schedule: '', storage_instructions: '', source_reference: '',
  verification_status: 'unverified', last_verified_at: null, image_document_id: null, personal_notes: '', archived_at: null, ...p,
});
export const pack = (id: string, medicine_id: string, p: Partial<MedicineStock> = {}): MedicineStock => ({
  ...base, id, medicine_id, quantity: 10, unit: 'tablets', purchase_date: null, expiry_date: null, batch_number: '', storage_location: '', family_member_id: null, personal_notes: '', reminders_on: true, reminder_days: [30, 7, 0], ...p,
});
export const source = (id: string, medicine_id: string, p: Partial<MedicineSource> = {}): MedicineSource => ({
  ...base, id, medicine_id, source_type: 'label', source_name: 'Pack leaflet', source_url: '', verification_status: 'verified', verified_date: '2026-12-01', reviewer: 'Me', version: '', ...p,
});
export const person = (id: string, display_name: string, date_of_birth: string | null = null): VaultPerson => ({ ...base, id, display_name, date_of_birth }) as VaultPerson;
