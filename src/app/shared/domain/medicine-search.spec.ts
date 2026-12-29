import { med } from './medicine-fixtures';
import { buildMedicineIndex, parseTerms, searchMedicines } from './medicine-search';

const meds = [
  med('dolo', { medicine_name: 'Dolo 650', brand_name: 'Dolo', generic_name: 'Paracetamol', active_ingredients: 'Paracetamol 650 mg', uses: 'Fever, headache', min_age: 12 }),
  med('crocin', { medicine_name: 'Crocin', generic_name: 'Acetaminophen', uses: 'జ్వరం, ఒళ్ళు నొప్పులు' }),
  med('ceti', { medicine_name: 'Cetzine', generic_name: 'Cetirizine', uses: 'Allergy, runny nose', category_id: 'allergy' }),
  med('hydra', { medicine_name: 'Hydralazine' }),
];
const index = buildMedicineIndex(meds, (id) => (id === 'allergy' ? 'Allergy' : ''));
const find = (q: string) => searchMedicines(index, parseTerms(q));
const ids = (q: string) => find(q).map((h) => h.medicine.id).sort();

describe('medicine search', () => {
  it('finds by brand, part of a name, generic name and ingredient synonym', () => {
    expect(ids('dolo')).toEqual(['dolo']);
    expect(ids('cetz')).toEqual(['ceti']);
    expect(ids('CETIRIZINE')).toEqual(['ceti']);
    expect(ids('paracetamol')).toEqual(['crocin', 'dolo']);
    expect(ids('acetaminophen')).toEqual(['crocin', 'dolo']);
    expect(ids('పారాసిటమాల్')).toEqual(['crocin', 'dolo']);
  });

  it('finds by use in English, Telugu and typed Telugu, whichever language was saved', () => {
    for (const q of ['fever', 'జ్వరం', 'జ్వరానికి', 'jwaram']) expect(ids(q)).toEqual(['crocin', 'dolo']);
    expect(ids('తలనొప్పి')).toEqual(['dolo']);
    expect(ids('body pain')).toEqual(['crocin']);
    expect(ids('allergy')).toEqual(['ceti']);
  });

  it('says why it matched, name first', () => {
    expect(find('dolo')[0]).toMatchObject({ matched: ['name'], similar: false });
    expect(find('fever')[0].matched).toEqual(['medical use']);
  });

  it('marks a look-alike spelling instead of passing it off as a match', () => {
    const [h] = find('hydralazin');
    expect(h).toMatchObject({ similar: false });
    expect(find('hydralizine')[0]).toMatchObject({ similar: true });
    expect(find('zzzzzz')).toEqual([]);
    expect(find('')).toEqual([]);
  });

  it('stays fast with 2,000 records', () => {
    const many = Array.from({ length: 2000 }, (_, i) => med(`m${i}`, { medicine_name: `Medicine ${i}`, generic_name: `Generic${i % 90}`, uses: 'fever, cough, cold and body pain', contraindications: 'x'.repeat(300) }));
    const idx = buildMedicineIndex(many, () => '');
    const t = performance.now();
    expect(searchMedicines(idx, parseTerms('medicine 1999'))[0].medicine.id).toBe('m1999');
    expect(searchMedicines(idx, parseTerms('జ్వరం')).length).toBe(2000);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
