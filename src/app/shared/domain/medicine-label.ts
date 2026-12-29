import { DosageForm, IsoDate, Medicine } from '../models/domain';
import { monthEnd } from './medicines';

/**
 * Reads the text of a medicine label (from the phone's text recognition, or typed in). Only what is
 * printed is returned; anything not found stays null. The result fills the form as a draft that the
 * user checks before saving.
 */
export interface LabelDraft {
  medicine_name: string | null;
  strength: string | null;
  dosage_form: DosageForm | null;
  active_ingredients: string | null;
  manufacturer: string | null;
  batch_number: string | null;
  expiry_date: IsoDate | null;
  drug_schedule: Medicine['drug_schedule'] | null;
  prescription_required: 'yes' | null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FORMS: [RegExp, DosageForm][] = [
  [/\btab(?:let)?s?\b/i, 'tablet'], [/\bcap(?:sule)?s?\b/i, 'capsule'], [/\b(?:oral )?suspension\b/i, 'suspension'], [/\bsyrup\b/i, 'syrup'], [/\bdrops\b/i, 'drops'], [/\bcream\b/i, 'cream'],
  [/\bointment\b/i, 'ointment'], [/\bgel\b/i, 'gel'], [/\blotion\b/i, 'lotion'], [/\binjection\b/i, 'injection'], [/\b(?:inhaler|rotacaps?|respules?)\b/i, 'inhaler'], [/\bspray\b/i, 'spray'], [/\bpowder\b/i, 'powder'],
];
const STRENGTH = /\b\d+(?:\.\d+)?\s?(?:mg|mcg|µg|g|ml|iu|%)(?:\s?\/\s?\d*(?:\.\d+)?\s?(?:ml|mg|g))?(?![a-z])/i;
const INGREDIENT = /([A-Z][A-Za-z][A-Za-z -]{2,50}?)\s+(?:I\.?P\.?|B\.?P\.?|U\.?S\.?P\.?)(?![A-Za-z])[\s.:…-]*(\d+(?:\.\d+)?\s?(?:mg|mcg|µg|g|ml|iu|%))?/g;
const NOT_NAME = /\b(exp|mfg|mfd|batch|b\.?\s?no|lot|mrp|price|schedule|warning|caution|store|keep|dosage|each|contains?|composition|manufactured|marketed|tablets?|capsules?|rx|licen[cs]e|lic|only|net|taxes|not to be sold)\b/i;

export function parseLabel(text: string): LabelDraft {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const flat = clean.replace(/\n/g, ' ');
  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);

  const ingredients: string[] = [];
  for (const m of flat.matchAll(INGREDIENT)) {
    const name = m[1].replace(/^.*\b(?:contains?|composition|tablet|capsule|coated|ml)\b[\s:]*/i, '').replace(/\s+(?:tablets?|capsules?|syrup|oral suspension|suspension|injection|cream|ointment|gel|drops)$/i, '').trim();
    if (name.length < 3) continue;
    const full = [name, m[2]?.trim()].filter(Boolean).join(' ');
    if (!ingredients.some((x) => x.toLowerCase() === full.toLowerCase())) ingredients.push(full);
  }
  const schedule = /\bschedule[\s'"“”:-]*(H1|H|X|G)\b/i.exec(flat)?.[1].toUpperCase() as Medicine['drug_schedule'] | undefined;
  const rx = /℞|(?:^|\s)Rx(?:\s|$)|\bprescription (?:drug|of a)\b|\bregistered medical practitioner\b/i.test(flat);
  const maker = /\b(?:manufactured|mfd\.?|marketed|mktd\.?)(?: in india)? by\s*:?\s*([^\n]*)(?:\n([^\n]+))?/i.exec(clean);
  const makerName = (maker?.[1].trim() || maker?.[2]?.trim() || '').split(/[,;]|\bat\b/)[0].trim();
  const nameLine = lines.find((l) => /[A-Za-z]{3}/.test(l) && l.length <= 40 && !NOT_NAME.test(l) && !/\bI\.?P\b|\bB\.?P\b/.test(l));

  return {
    medicine_name: nameLine?.replace(/[®™]/g, '').trim() || null,
    strength: STRENGTH.exec(nameLine ?? '')?.[0].trim() ?? (ingredients.length <= 1 ? (STRENGTH.exec(flat)?.[0].trim() ?? null) : null),
    dosage_form: FORMS.find(([re]) => re.test(flat))?.[1] ?? null,
    active_ingredients: ingredients.join(', ') || null,
    manufacturer: makerName.length >= 3 ? makerName.slice(0, 160) : null,
    batch_number: /\b(?:b\.?\s?no|batch(?:\s?no)?|lot(?:\s?no)?)\b[.:\s-]*([A-Z0-9][A-Z0-9/-]{2,20})/i.exec(flat)?.[1].toUpperCase() ?? null,
    expiry_date: expiryIn(flat),
    drug_schedule: schedule ?? null,
    prescription_required: rx || (schedule && schedule !== 'G') ? 'yes' : null,
  };
}

/** "EXP 08/2027", "Expiry Date: AUG 27", "Use before 31-08-2027". A month alone means its last day. */
export function expiryIn(text: string): IsoDate | null {
  const at = /\b(?:exp(?:iry|ires?|\.)?(?:\s?date)?|use before|best before)\b[\s.:-]*/i.exec(text);
  if (!at) return null;
  const s = text.slice(at.index + at[0].length, at.index + at[0].length + 24);
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const ok = (y: number, m: number) => y >= 2000 && y <= 2100 && m >= 1 && m <= 12;
  let m = /^(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})\b/.exec(s);
  if (m) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), year(m[3])];
    return ok(y, mo) && d >= 1 && d <= Number(monthEnd(y, mo).slice(8)) ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  }
  m = /^(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})\b/.exec(s);
  if (m) return ok(year(m[2]), Number(m[1])) ? monthEnd(year(m[2]), Number(m[1])) : null;
  m = /^(?:\d{1,2}\s?[-/. ]\s?)?([A-Za-z]{3,9})\.?\s?[-/.,' ]*\s?(\d{4}|\d{2})\b/.exec(s);
  const mo = m ? MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1 : 0;
  return m && ok(year(m[2]), mo) ? monthEnd(year(m[2]), mo) : null;
}
