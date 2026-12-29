import { Medicine } from '../models/domain';
import { wordScore } from './app-search';
import { ageLabel, DOSAGE_FORMS } from './medicines';

/**
 * On-device medicine search in English and Telugu. Records are indexed once (normalised words,
 * health topics, ingredient synonyms) and every search runs in memory, so it works offline.
 *
 * A look-alike spelling is never passed off as a match: it is returned only when nothing matches
 * exactly, and marked `similar`, because two medicines can differ by a letter or two.
 */

const TELUGU = /[\u0C00-\u0C7F]/;
export const hasTelugu = (s: string) => TELUGU.test(s);

/** Lower case, composed letters, no zero-width joiners, single spaces. */
export function normalize(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
}

/**
 * Health topics → the words people use for them. Telugu entries are word stems, so inflected forms
 * ("జ్వరానికి", "దగ్గుకు") match too. Topics only find records whose own text mentions them.
 */
const TOPICS: Record<string, string[]> = {
  fever: ['fever', 'fevers', 'pyrexia', 'high temperature', 'jwaram', 'jvaram', 'jwaraniki', 'జ్వర'],
  headache: ['headache', 'headaches', 'head ache', 'migraine', 'thalanoppi', 'talanoppi', 'tala noppi', 'తలనొప్పి', 'తల నొప్పి'],
  'stomach pain': ['stomach pain', 'stomach ache', 'stomachache', 'abdominal pain', 'kadupu noppi', 'కడుపు నొప్పి', 'కడుపునొప్పి'],
  'sore throat': ['sore throat', 'throat pain', 'gonthu noppi', 'గొంతు నొప్పి', 'గొంతునొప్పి'],
  'body pain': ['body pain', 'body pains', 'body ache', 'body aches', 'ollu noppulu', 'ఒళ్ళు నొప్పు', 'ఒళ్లు నొప్పు'],
  toothache: ['toothache', 'tooth pain', 'dental pain', 'panti noppi', 'పంటి నొప్పి', 'పన్ను నొప్పి'],
  pain: ['pain', 'pains', 'painkiller', 'painkillers', 'analgesic', 'ache', 'noppi', 'noppulu', 'నొప్పి', 'నొప్పు'],
  cold: ['cold', 'common cold', 'runny nose', 'jalubu', 'జలుబు'],
  cough: ['cough', 'coughs', 'daggu', 'దగ్గు'],
  allergy: ['allergy', 'allergies', 'allergic', 'అలర్జీ', 'ఎలర్జీ', 'అలెర్జీ'],
  itching: ['itching', 'itch', 'itchy', 'durada', 'దురద'],
  acidity: ['acidity', 'acid reflux', 'heartburn', 'antacid', 'gas trouble', 'gastric', 'ఎసిడిటీ', 'అసిడిటీ', 'గ్యాస్', 'కడుపు మంట', 'కడుపులో మంట'],
  indigestion: ['indigestion', 'digestion', 'digestive', 'ajeerthi', 'అజీర్తి', 'జీర్ణ'],
  diarrhoea: ['diarrhoea', 'diarrhea', 'loose motion', 'loose motions', 'virechanalu', 'విరేచన'],
  vomiting: ['vomiting', 'vomit', 'nausea', 'vanthulu', 'vantulu', 'వాంతు', 'వాంతి', 'వికారం'],
  constipation: ['constipation', 'malabaddakam', 'మలబద్ధక', 'మలబద్దక'],
  diabetes: ['diabetes', 'diabetic', 'blood sugar', 'madhumeham', 'మధుమేహ', 'షుగర్'],
  'blood pressure': ['blood pressure', 'hypertension', 'bp', 'రక్తపోటు', 'బీపీ'],
  asthma: ['asthma', 'wheezing', 'ubbasam', 'ఆస్తమా', 'ఉబ్బస'],
  infection: ['infection', 'infections', 'ఇన్ఫెక్షన్'],
  skin: ['skin', 'rash', 'rashes', 'charmam', 'చర్మ'],
  wound: ['wound', 'wounds', 'cut', 'cuts', 'burn', 'burns', 'gayam', 'గాయ', 'కాలిన'],
  'first aid': ['first aid', 'ప్రథమ చికిత్స'],
  vitamin: ['vitamin', 'vitamins', 'supplement', 'supplements', 'విటమిన్'],
  antibiotic: ['antibiotic', 'antibiotics', 'యాంటీబయాటిక్', 'యాంటిబయాటిక్'],
};

/** Different names of the same ingredient (international, US and Telugu spellings). First = the name shown. */
const INGREDIENTS: string[][] = [
  ['paracetamol', 'acetaminophen', 'పారాసిటమాల్', 'పారాసెటమాల్', 'పారాసిటమోల్'],
  ['ibuprofen', 'ఐబుప్రోఫెన్', 'ఇబుప్రోఫెన్'],
  ['aspirin', 'acetylsalicylic acid', 'ఆస్పిరిన్'],
  ['diclofenac', 'డైక్లోఫెనాక్'],
  ['cetirizine', 'cetrizine', 'సెటిరిజిన్', 'సిట్రిజిన్'],
  ['amoxicillin', 'amoxycillin', 'అమోక్సిసిలిన్', 'అమాక్సిసిలిన్'],
  ['azithromycin', 'అజిత్రోమైసిన్'],
  ['salbutamol', 'albuterol', 'సాల్బుటమాల్'],
  ['adrenaline', 'epinephrine'],
  ['chlorpheniramine', 'chlorphenamine'],
  ['lidocaine', 'lignocaine'],
  ['omeprazole', 'ఒమెప్రజోల్'],
  ['pantoprazole', 'పాంటోప్రజోల్'],
  ['metformin', 'మెట్‌ఫార్మిన్', 'మెట్ఫార్మిన్'],
  ['insulin', 'ఇన్సులిన్'],
];

interface Term {
  key: string;
  text: string;
  re: RegExp | null;
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const terms = (groups: [string, string[]][]): Term[] =>
  groups
    .flatMap(([key, list]) => list.map((t) => normalize(t)).map((text) => ({ key, text, re: hasTelugu(text) ? null : new RegExp(`\\b${esc(text)}\\b`, 'g') })))
    // Longest first: "తలనొప్పి" is a headache, not also "నొప్పి".
    .sort((a, b) => b.text.length - a.text.length);
const TOPIC_TERMS = terms(Object.entries(TOPICS));
const INGREDIENT_TERMS = terms(INGREDIENTS.map((g) => [g[0], g]));

function extract(text: string, list: Term[]): { keys: Set<string>; rest: string } {
  const keys = new Set<string>();
  let rest = text;
  for (const t of list) {
    // A Telugu stem takes the rest of its word with it.
    const next = t.re ? rest.replace(t.re, ' ') : rest.includes(t.text) ? rest.replace(new RegExp(`${esc(t.text)}[\u0C00-\u0C7F]*`, 'g'), ' ') : rest;
    if (next !== rest) {
      keys.add(t.key);
      rest = next;
    }
  }
  return { keys, rest };
}

export const topicsIn = (text: string) => extract(normalize(text), TOPIC_TERMS).keys;
export const ingredientsIn = (text: string) => extract(normalize(text), INGREDIENT_TERMS).keys;

export const wordsIn = (text: string) => normalize(text).split(/[^a-z0-9\u0C00-\u0C7F]+/).filter((w) => w.length > 1);

// ------------------------------------------------------------------------------ index

type FieldKey = 'name' | 'brand' | 'generic' | 'ingredient' | 'use' | 'category' | 'age' | 'maker' | 'form';
const FIELD_LABEL: Record<FieldKey, string> = { name: 'name', brand: 'brand', generic: 'generic name', ingredient: 'ingredient', use: 'medical use', category: 'category', age: 'age limit', maker: 'manufacturer', form: 'form' };
const WEIGHT: Record<FieldKey, number> = { name: 100, brand: 90, generic: 85, ingredient: 80, use: 50, category: 40, age: 20, maker: 20, form: 10 };
/** Only names are matched by close spelling. */
const NAMES: readonly FieldKey[] = ['name', 'brand', 'generic', 'ingredient'];

interface IndexedMedicine {
  medicine: Medicine;
  fields: { key: FieldKey; words: string[]; topics: Set<string>; ingredients: Set<string> }[];
}
export type MedicineIndex = readonly IndexedMedicine[];

export function buildMedicineIndex(medicines: readonly Medicine[], categoryName: (id: string | null) => string): MedicineIndex {
  return medicines
    .filter((m) => !m.deleted_at)
    .map((m) => {
      const text: Record<FieldKey, string> = {
        name: `${m.medicine_name} ${m.strength}`,
        brand: m.brand_name,
        generic: m.generic_name,
        ingredient: m.active_ingredients,
        use: m.uses,
        category: categoryName(m.category_id),
        age: `${m.age_restrictions} ${ageLabel(m) ?? ''}`,
        maker: m.manufacturer,
        form: DOSAGE_FORMS.find(([k]) => k === m.dosage_form)?.[1] ?? '',
      };
      return {
        medicine: m,
        fields: (Object.keys(text) as FieldKey[])
          .filter((k) => text[k].trim())
          .map((key) => ({ key, words: wordsIn(text[key]), topics: key === 'use' || key === 'category' ? topicsIn(text[key]) : new Set<string>(), ingredients: NAMES.includes(key) ? ingredientsIn(text[key]) : new Set<string>() })),
      };
    });
}

export interface MedicineHit {
  medicine: Medicine;
  score: number;
  /** "ingredient, medical use" */
  matched: string[];
  /** Matched only by a close spelling: the user must check the name. */
  similar: boolean;
}

export interface ParsedTerms {
  topics: string[];
  ingredients: string[];
  words: string[];
}

export function parseTerms(query: string, stop: ReadonlySet<string> = new Set()): ParsedTerms {
  const i = extract(normalize(query), INGREDIENT_TERMS);
  const t = extract(i.rest, TOPIC_TERMS);
  return { ingredients: [...i.keys], topics: [...t.keys], words: [...new Set(wordsIn(t.rest))].filter((w) => !stop.has(w)) };
}

/**
 * Best matches first. Names, ingredients and other words must match as many as possible; with
 * several health topics ("cold and cough") any of them is enough.
 */
export function searchMedicines(index: MedicineIndex, q: ParsedTerms): MedicineHit[] {
  if (!q.topics.length && !q.ingredients.length && !q.words.length) return [];
  const run = (fuzzy: boolean): MedicineHit[] => {
    const rows = index.map(({ medicine, fields }) => {
      let score = 0;
      let hard = 0;
      let topics = 0;
      const matched = new Set<FieldKey>();
      const best = (test: (f: IndexedMedicine['fields'][number]) => number) => {
        let top = 0;
        let key: FieldKey | null = null;
        for (const f of fields) {
          const s = test(f) * WEIGHT[f.key];
          if (s > top) [top, key] = [s, f.key];
        }
        if (key) matched.add(key);
        score += top;
        return top > 0;
      };
      for (const t of q.topics) if (best((f) => (f.topics.has(t) ? 1 : 0))) topics++;
      for (const g of q.ingredients) if (best((f) => (f.ingredients.has(g) ? 1 : 0))) hard++;
      for (const w of q.words) {
        const ok = best((f) => {
          let s = 0;
          for (const x of f.words) {
            if (x === w) return 1;
            if (w.length >= 3 && x.startsWith(w)) s = Math.max(s, 0.7);
            else if (fuzzy && w.length >= 5 && NAMES.includes(f.key) && wordScore(w, x) === 1) s = Math.max(s, 0.35);
          }
          return s;
        });
        if (ok) hard++;
      }
      return { medicine, score, hard, topics, matched };
    });
    const needHard = q.ingredients.length + q.words.length > 0;
    const topHard = Math.max(0, ...rows.map((r) => r.hard));
    return rows
      .filter((r) => (needHard ? topHard > 0 && r.hard === topHard : r.topics > 0))
      .sort((a, b) => b.score - a.score || a.medicine.medicine_name.localeCompare(b.medicine.medicine_name))
      .map((r) => ({ medicine: r.medicine, score: r.score, matched: [...r.matched].map((k) => FIELD_LABEL[k]), similar: fuzzy }));
  };
  const exact = run(false);
  return exact.length ? exact : run(true);
}
