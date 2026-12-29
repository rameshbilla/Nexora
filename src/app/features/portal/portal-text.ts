import { FREQUENCY_LABEL } from '../../shared/domain/lending';
import { InterestFrequency, IsoDate } from '../../shared/models/domain';

export type PdfLang = 'en' | 'te';

const MONTHS: Record<PdfLang, string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  te: ['జనవరి', 'ఫిబ్రవరి', 'మార్చి', 'ఏప్రిల్', 'మే', 'జూన్', 'జూలై', 'ఆగస్టు', 'సెప్టెంబర్', 'అక్టోబర్', 'నవంబర్', 'డిసెంబర్'],
};

export function rateText(l: { rate_bps: number; frequency: InterestFrequency }): string {
  return `${l.rate_bps / 100}% ${FREQUENCY_LABEL[l.frequency]}`;
}

/** "7 Nov 2026": a receipt or statement always says the year. */
export function fullDate(d: IsoDate, lang: PdfLang = 'en'): string {
  const m = MONTHS[lang][+d.slice(5, 7) - 1];
  return `${+d.slice(8, 10)} ${lang === 'en' ? m.slice(0, 3) : m} ${d.slice(0, 4)}`;
}

/** "December 2026" for a whole calendar month, else both dates. */
export function monthText(from: IsoDate, to: IsoDate, lang: PdfLang = 'en'): string {
  const whole = from.slice(0, 7) === to.slice(0, 7) && from.slice(8) === '01' && new Date(Date.UTC(+to.slice(0, 4), +to.slice(5, 7), 0)).getUTCDate() === +to.slice(8);
  return whole ? `${MONTHS[lang][+from.slice(5, 7) - 1]} ${from.slice(0, 4)}` : `${fullDate(from, lang)} - ${fullDate(to, lang)}`;
}
