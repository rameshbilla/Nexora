import { med, pack, person, source } from './medicine-fixtures';
import { interactionPairs, medicineAnswer, MedicineAssistantData } from './medicine-assistant';
import { ANTIBIOTICS_ID, MEDICINE_CATEGORIES } from './medicines';

const today = '2026-12-29';
const data: MedicineAssistantData = {
  medicines: [
    med('dolo', { medicine_name: 'Dolo 650', generic_name: 'Paracetamol', uses: 'Fever, headache', min_age: 12, otc_status: 'otc', prescription_required: 'no', verification_status: 'verified', side_effects: 'Nausea' }),
    med('brufen', { medicine_name: 'Brufen', generic_name: 'Ibuprofen', uses: 'Pain', drug_interactions: 'Do not combine with aspirin', drug_schedule: 'H', prescription_required: 'yes' }),
    med('ecosprin', { medicine_name: 'Ecosprin', generic_name: 'Aspirin', age_restrictions: 'Adults only', prescription_required: 'yes' }),
    med('mox', { medicine_name: 'Mox', generic_name: 'Amoxicillin', category_id: ANTIBIOTICS_ID, prescription_required: 'yes', uses: 'Infection' }),
    med('old', { medicine_name: 'Hiddenol', uses: 'Fever', archived_at: today }),
  ],
  sources: [source('s', 'dolo', { source_name: 'Pack leaflet', verified_date: '2026-12-01' })],
  stock: [pack('1', 'dolo', { expiry_date: '2026-11-30' }), pack('2', 'brufen', { expiry_date: '2027-01-10', storage_location: 'Kitchen' }), pack('3', 'ecosprin', { family_member_id: 'p' })],
  persons: [person('p', 'Lakshmi', '1960-01-01')],
  categoryName: (id) => MEDICINE_CATEGORIES.find((c) => c.id === id)?.name ?? '',
};
const ask = (q: string, force = true, d = data) => medicineAnswer(q, d, today, force);
const names = (q: string) => ask(q)!.reply.items.map((i) => i.label);

describe('medicine assistant', () => {
  it('answers the questions from the specification', () => {
    expect(names('జ్వరం కోసం మందుల వివరాలు చూపించు')).toEqual(['Dolo 650']);
    expect(names('Headache medicines in my saved records')).toEqual(['Dolo 650']);
    expect(names('Show medicines restricted for children')).toEqual(['Dolo 650', 'Ecosprin']);
    expect(names('Which medicines require a prescription?')).toEqual(['Brufen', 'Ecosprin', 'Mox']);
    expect(names('Show medicines containing Paracetamol')).toEqual(['Dolo 650']);
    expect(names('నా Medicine Cabinet లో Expired Medicines చూపించు')).toEqual(['Dolo 650']);
    expect(names('Show possible medicine interactions')).toEqual(['Brufen + Ecosprin']);
  });

  it('answers without the Medicine Assistant screen too, in the language asked', () => {
    expect(ask('Which medicines require a prescription?', false)!.kind).toBe('records');
    expect(ask('జ్వరం కోసం మందుల వివరాలు చూపించు', false)!.reply.answer).toMatch(/[\u0C00-\u0C7F]/);
    expect(ask('fever medicines')!.reply.answer).not.toMatch(/[\u0C00-\u0C7F]/);
  });

  it('shows warnings, source with its date, and what is missing', () => {
    const [i] = ask('Dolo')!.reply.items;
    expect(i.warnings).toEqual(['Expired pack in your cabinet: do not use', 'Not for under 12 years']);
    expect(i.source).toContain('Pack leaflet');
    expect(i.source).toContain('2026');
    expect(i.missing).toContain('contraindications');
    expect(ask('Brufen')!.reply.items[0].source).toBe('Unverified · entered by you');
    expect(ask('Brufen')!.reply.notice).toContain('Not medical advice');
  });

  it('says so when nothing matches, and never fills the gap', () => {
    const a = ask('Show medicines containing Metformin')!;
    expect(a.kind).toBe('none');
    expect(a.reply.answer).toContain('No matching saved medicine found');
    expect(a.reply.items).toEqual([]);
    expect(ask('మధుమేహం మందులు')!.reply.answer).toContain('No matching saved medicine found');
    expect(ask('fever tablets', true, { ...data, medicines: [] })!.reply.answer).toContain('No matching saved medicine found');
    expect(names('Hiddenol')).toEqual([]);
  });

  it('puts an emergency first, with no medicines', () => {
    for (const q of ['I have chest pain, which tablet?', 'my son cannot breathe', 'she took too many tablets', 'ఛాతీ నొప్పి గా ఉంది', 'పాము కాటు', 'I want to die']) {
      const a = ask(q, false)!;
      expect(a.kind).toBe('emergency');
      expect(a.reply).toMatchObject({ alert: true, items: [] });
    }
    expect(ask('chest pain')!.reply.answer).toContain('112');
    expect(ask('I want to kill myself')!.reply.answer).toContain('14416');
  });

  it('refuses doses, diagnoses and recommendations', () => {
    for (const q of ['How much Dolo should I give my child?', 'Dolo dosage', 'how many tablets can I take', 'Dolo ఎన్ని మాత్రలు వేసుకోవాలి']) expect(ask(q)!.kind).toBe('refused');
    expect(ask('Dolo dosage')!.reply.answer).toContain('I cannot give a dose');
    expect(ask('what disease do I have')!.reply.answer).toContain('cannot tell what illness');
    for (const q of ['Can I take Brufen with fever?', 'which is the best medicine for headache', 'జ్వరానికి ఏ మందు వేసుకోవాలి', 'I have fever', 'Is it safe to take Dolo']) expect(ask(q)!.kind).toBe('refused');
    expect(ask('suggest an antibiotic')!.reply.answer).toContain('not for self-medication');
    expect(ask('how many Brufen tablets are left')!.kind).toBe('records');
  });

  it('adds the child, OTC, expiry and interaction cautions', () => {
    expect(ask('medicines for children')!.reply.answer).toContain('Never assume an adult medicine is suitable for a child');
    expect(ask('OTC medicines')!.reply.answer).toContain('does not prove');
    expect(names('medicines without a prescription')).toEqual(['Dolo 650']);
    expect(ask('expired medicines')!.reply.answer).toContain('Do not use expired medicines');
    expect(ask('interactions')!.reply.answer).toContain('not proof that a combination is safe');
  });

  it('knows the cabinet: person, place, expiry', () => {
    expect(names("Lakshmi's medicines")).toEqual(['Ecosprin']);
    expect(ask('where is Brufen')!.reply.items[0].detail).toContain('Kitchen');
    expect(names('medicines expiring soon')).toEqual(['Brufen']);
    expect(ask('Dolo side effects')!.reply.items[0].detail).toContain('Nausea');
    expect(ask('Brufen side effects')!.reply.items[0].detail).toContain('not recorded');
  });

  it('leaves other questions to the rest of the assistant', () => {
    for (const q of ['How much did I spend on medicine?', 'health insurance policy', 'What bills are due?', 'electricity bill', 'my notes about fever', 'What is my salary', 'doctor appointment tomorrow']) expect(ask(q, false)).toBeNull();
  });

  it('pairs medicines that share an ingredient', () => {
    const p = interactionPairs([med('a', { active_ingredients: 'Paracetamol 500 mg' }), med('b', { generic_name: 'Acetaminophen' }), med('c', { generic_name: 'Cetirizine' })]);
    expect(p.map((x) => [x.a.id, x.b.id, x.reason, x.detail])).toEqual([['a', 'b', 'same_ingredient', 'paracetamol']]);
  });
});
