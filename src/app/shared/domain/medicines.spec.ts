import { med, pack, person, source } from './medicine-fixtures';
import { ageConflict, ageLabel, ANTIBIOTICS_ID, expiryReminderDates, expiryText, filterStock, isAntibiotic, isOtc, isRestrictedForChildren, maskMedicineEvents, medicineDueEvents, medicineReminderDrafts, missingInfo, monthEnd, PRESCRIPTION_ID, rxState, stockStatus, stockViews, verificationOf, warningsFor } from './medicines';

const today = '2026-12-29';
const labels = (m: ReturnType<typeof med>) => warningsFor(m).map((w) => w.label);

describe('medicine rules', () => {
  it('lets any sign of a prescription win over an OTC mark', () => {
    expect(isOtc(med('a', { otc_status: 'otc' }))).toBe(true);
    for (const p of [{ drug_schedule: 'H' as const }, { drug_schedule: 'H1' as const }, { drug_schedule: 'X' as const }, { prescription_required: 'yes' as const }, { category_id: PRESCRIPTION_ID }]) {
      const m = med('a', { otc_status: 'otc', ...p });
      expect(rxState(m)).toBe('required');
      expect(isOtc(m)).toBe(false);
      expect(warningsFor(m)[0]).toMatchObject({ tone: 'bad', label: 'Prescription only' });
    }
    expect(rxState(med('a'))).toBe('unknown');
    expect(labels(med('a'))).toContain('Prescription: not recorded');
  });

  it('warns about antibiotics by category or by name', () => {
    expect(isAntibiotic(med('a', { category_id: ANTIBIOTICS_ID }))).toBe(true);
    for (const n of ['Amoxicillin', 'Azithromycin', 'Ciprofloxacin', 'Cefixime', 'Doxycycline', 'Metronidazole']) expect(labels(med('a', { generic_name: n }))).toContain('Antibiotic');
    expect(isAntibiotic(med('a', { generic_name: 'Paracetamol' }))).toBe(false);
  });

  it('shows age limits and never treats a missing one as safe', () => {
    expect(ageLabel(med('a', { min_age: 12 }))).toBe('Not for under 12 years');
    expect(ageLabel(med('a', { min_age: 0.5 }))).toBe('Not for under 6 months');
    expect(ageLabel(med('a', { min_age: 12, max_age: 60 }))).toBe('Only for 12 years to 60 years');
    expect(ageLabel(med('a'))).toBeNull();
    expect(missingInfo(med('a'))).toContain('age limits');
    expect(isRestrictedForChildren(med('a', { age_restrictions: 'Adults only' }))).toBe(true);
    expect(isRestrictedForChildren(med('a', { age_restrictions: 'పిల్లలకు ఇవ్వకూడదు' }))).toBe(true);
    expect(isRestrictedForChildren(med('a', { max_age: 60 }))).toBe(false);
  });

  it('flags a family member outside the recorded ages', () => {
    const m = med('a', { min_age: 12, max_age: 60 });
    expect(ageConflict(m, person('p', 'Chinni', '2020-01-01'), today)).toBe('Chinni is 6 years old. Only for 12 years to 60 years.');
    expect(ageConflict(m, person('p', 'Tata', '1950-01-01'), today)).toContain('76 years');
    expect(ageConflict(m, person('p', 'Anna', '1990-01-01'), today)).toBeNull();
    expect(ageConflict(m, person('p', 'Amma'), today)).toBeNull();
  });

  it('keeps a medicine usable through its expiry date', () => {
    expect(stockStatus(pack('s', 'a', { expiry_date: today }), today)).toBe('expiring');
    expect(stockStatus(pack('s', 'a', { expiry_date: '2026-12-28' }), today)).toBe('expired');
    expect(stockStatus(pack('s', 'a', { expiry_date: '2027-01-28' }), today)).toBe('expiring');
    expect(stockStatus(pack('s', 'a', { expiry_date: '2027-01-29' }), today)).toBe('ok');
    expect(stockStatus(pack('s', 'a'), today)).toBe('no_date');
    expect(stockStatus(pack('s', 'a', { quantity: 0 }), today)).toBe('finished');
    expect(expiryText('2026-12-28', today)).toBe('Expired yesterday');
    expect(monthEnd(2028, 2)).toBe('2028-02-29');
  });

  it('filters the cabinet and leaves archived medicines out', () => {
    const meds = [med('a', { otc_status: 'otc' }), med('b', { drug_schedule: 'H' }), med('c', { archived_at: today })];
    const v = stockViews([pack('1', 'a', { expiry_date: '2026-01-01' }), pack('2', 'b', { expiry_date: '2027-01-05' }), pack('3', 'c'), pack('4', 'b', { expiry_date: '2028-01-05' })], meds, [], today);
    const ids = (f: Parameters<typeof filterStock>[1]) => filterStock(v, f).map((x) => x.stock.id);
    expect([ids('all'), ids('active'), ids('expiring'), ids('expired'), ids('rx'), ids('otc')]).toEqual([['1', '2', '4'], ['2', '4'], ['2'], ['1'], ['2', '4'], ['1']]);
  });

  it('claims "checked" only for a trusted source, and only while it is current', () => {
    const m = med('a', { verification_status: 'verified' });
    expect(verificationOf(m, [source('s', 'a')], today).state).toBe('verified');
    expect(verificationOf(m, [], today).state).toBe('unverified');
    expect(verificationOf(m, [source('s', 'a', { source_type: 'other' })], today).state).toBe('unverified');
    expect(verificationOf(m, [source('s', 'b')], today).state).toBe('unverified');
    expect(verificationOf(m, [source('s', 'a', { verified_date: '2025-12-01' })], today).state).toBe('needs_recheck');
    expect(verificationOf({ ...m, verification_status: 'needs_recheck' }, [source('s', 'a')], today).state).toBe('needs_recheck');
  });

  it('makes reminders that never name the medicine', () => {
    expect(expiryReminderDates('2027-01-10', [30, 7, 0], true, today)).toEqual(['2027-01-03', '2027-01-10']);
    expect(expiryReminderDates('2027-01-10', [7], false, today)).toEqual([]);
    const meds = [med('a', { medicine_name: 'SecretName' })];
    const stock = [pack('s', 'a', { expiry_date: '2027-01-10' })];
    const rem = (p = {}) => ({ id: 'r', user_id: 'u1', inventory_id: 's', reminder_type: 'expiry' as const, reminder_date: '2027-01-03', notification_status: 'scheduled' as const, created_at: '', updated_at: '', deleted_at: null, ...p });
    const now = new Date('2026-12-29T10:00:00');
    const [d] = medicineReminderDrafts([rem()], stock, meds, now);
    expect(d.title).toBe('A medicine in your cabinet expires in 7 days');
    expect(JSON.stringify(d)).not.toContain('SecretName');
    expect(new Date(d.remind_at).getHours()).toBe(9);
    expect(medicineReminderDrafts([rem({ notification_status: 'dismissed' })], stock, meds, now)).toEqual([]);
    expect(medicineReminderDrafts([rem({ reminder_date: '2026-12-29' })], stock, meds, now)).toEqual([]);
    expect(medicineReminderDrafts([rem()], [{ ...stock[0], quantity: 0 }], meds, now)).toEqual([]);
    expect(medicineReminderDrafts([rem()], stock, [{ ...meds[0], archived_at: today }], now)).toEqual([]);
    const events = medicineDueEvents(stock, meds, '2027-01-01', '2027-01-31', today);
    expect(events[0]).toMatchObject({ title: 'SecretName expires', date: '2027-01-10', link: '/medicines/a' });
    expect(JSON.stringify(maskMedicineEvents(events))).not.toContain('SecretName');
  });
});
