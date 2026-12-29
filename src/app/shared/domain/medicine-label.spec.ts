import { expiryIn, parseLabel } from './medicine-label';

describe('medicine label reading', () => {
  it('reads a strip', () => {
    const d = parseLabel('Sampol 500\nParacetamol Tablets IP 500 mg\nEach uncoated tablet contains:\nParacetamol IP 500 mg\nB.No. AB1234\nMFG 09/2025  EXP 08/2027\nMfd. by: Sample Labs Ltd, Hyderabad\nSchedule H1 drug');
    expect(d).toMatchObject({ medicine_name: 'Sampol 500', dosage_form: 'tablet', active_ingredients: 'Paracetamol 500 mg', strength: '500 mg', batch_number: 'AB1234', expiry_date: '2027-08-31', drug_schedule: 'H1', prescription_required: 'yes', manufacturer: 'Sample Labs Ltd' });
  });

  it('leaves out what is not printed', () => {
    expect(parseLabel('')).toEqual({ medicine_name: null, strength: null, dosage_form: null, active_ingredients: null, manufacturer: null, batch_number: null, expiry_date: null, drug_schedule: null, prescription_required: null });
    expect(parseLabel('Sampol\nMFG 09/2025').expiry_date).toBeNull();
  });

  it('understands the usual expiry formats and refuses impossible dates', () => {
    expect(expiryIn('EXP. AUG 27')).toBe('2027-08-31');
    expect(expiryIn('Expiry Date: 02/2028')).toBe('2028-02-29');
    expect(expiryIn('Use before 15-08-2027')).toBe('2027-08-15');
    expect(expiryIn('EXP 13/2027')).toBeNull();
    expect(expiryIn('EXP 31/02/2027')).toBeNull();
  });
});
