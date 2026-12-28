import { IsoDate } from '../models/domain';

/**
 * Indian holidays (pure). The dates are the Central Government's own lists (DoPT O.M.
 * F.No.12/2/2023-JCA of 03.07.2025 for 2026 and of 16.07.2026 for 2027): `public` are its
 * gazetted holidays, `optional` its restricted ones. Most festivals follow the moon, so their
 * dates cannot be worked out: add each year's list here when it is issued (usually in July).
 * Years without a list show only the holidays that have the same date every year.
 */
export type HolidayKind = 'public' | 'optional';

export interface Holiday {
  date: IsoDate;
  name: string;
  kind: HolidayKind;
}

const FIXED = {
  public: { '01-26': 'Republic Day', '08-15': 'Independence Day', '10-02': 'Gandhi Jayanti', '12-25': 'Christmas Day' },
  optional: { '01-01': 'New Year’s Day', '12-24': 'Christmas Eve' },
} as const;

type YearList = Record<HolidayKind, ReadonlyArray<readonly [monthDay: string, name: string]>>;

/** Holidays whose date changes every year. */
const MOVING: Readonly<Record<number, YearList>> = {
  2026: {
    public: [
      ['03-04', 'Holi'],
      ['03-21', 'Id-ul-Fitr (Ramzan)'],
      ['03-26', 'Ram Navami'],
      ['03-31', 'Mahavir Jayanti'],
      ['04-03', 'Good Friday'],
      ['05-01', 'Buddha Purnima'],
      ['05-27', 'Id-ul-Zuha (Bakrid)'],
      ['06-26', 'Muharram'],
      ['08-26', 'Milad-un-Nabi (Id-e-Milad)'],
      ['09-04', 'Janmashtami'],
      ['10-20', 'Dussehra (Vijaya Dashami)'],
      ['11-08', 'Diwali (Deepavali)'],
      ['11-24', 'Guru Nanak Jayanti'],
    ],
    optional: [
      ['01-03', 'Hazrat Ali’s Birthday'],
      ['01-14', 'Makar Sankranti / Pongal / Magha Bihu'],
      ['01-23', 'Basant Panchami'],
      ['02-01', 'Guru Ravidas Jayanti'],
      ['02-12', 'Swami Dayananda Saraswati Jayanti'],
      ['02-15', 'Maha Shivaratri'],
      ['02-19', 'Shivaji Jayanti'],
      ['03-03', 'Holika Dahan / Dolyatra'],
      ['03-19', 'Ugadi / Gudi Padwa / Cheti Chand'],
      ['03-20', 'Jamat-ul-Vida'],
      ['04-05', 'Easter Sunday'],
      ['04-14', 'Vaisakhi / Vishu / Tamil New Year'],
      ['04-15', 'Bengali New Year / Bohag Bihu'],
      ['05-09', 'Rabindranath Tagore Jayanti'],
      ['07-16', 'Rath Yatra'],
      ['08-15', 'Parsi New Year (Navroz)'],
      ['08-26', 'Onam (Thiruvonam)'],
      ['08-28', 'Raksha Bandhan'],
      ['09-14', 'Ganesh Chaturthi'],
      ['10-18', 'Durga Puja (Saptami)'],
      ['10-19', 'Durga Ashtami'],
      ['10-20', 'Maha Navami'],
      ['10-26', 'Maharishi Valmiki Jayanti'],
      ['10-29', 'Karwa Chauth'],
      ['11-08', 'Naraka Chaturdashi'],
      ['11-09', 'Govardhan Puja'],
      ['11-11', 'Bhai Dooj'],
      ['11-15', 'Chhath Puja'],
      ['11-24', 'Guru Tegh Bahadur Martyrdom Day'],
      ['12-23', 'Hazrat Ali’s Birthday'],
    ],
  },
  2027: {
    public: [
      ['03-10', 'Id-ul-Fitr (Ramzan)'],
      ['03-23', 'Holi'],
      ['03-26', 'Good Friday'],
      ['04-15', 'Ram Navami'],
      ['04-19', 'Mahavir Jayanti'],
      ['05-17', 'Id-ul-Zuha (Bakrid)'],
      ['05-20', 'Buddha Purnima'],
      ['06-16', 'Muharram'],
      ['08-15', 'Milad-un-Nabi (Id-e-Milad)'],
      ['08-25', 'Janmashtami'],
      ['10-09', 'Dussehra (Vijaya Dashami)'],
      ['10-29', 'Diwali (Deepavali)'],
      ['11-14', 'Guru Nanak Jayanti'],
    ],
    optional: [
      ['01-14', 'Makar Sankranti / Magha Bihu'],
      ['01-15', 'Pongal / Guru Gobind Singh Jayanti'],
      ['02-11', 'Basant Panchami'],
      ['02-19', 'Shivaji Jayanti'],
      ['02-20', 'Guru Ravidas Jayanti'],
      ['03-02', 'Swami Dayananda Saraswati Jayanti'],
      ['03-05', 'Jamat-ul-Vida'],
      ['03-06', 'Maha Shivaratri'],
      ['03-22', 'Holika Dahan / Dolyatra'],
      ['03-28', 'Easter Sunday'],
      ['04-07', 'Ugadi / Gudi Padwa / Cheti Chand'],
      ['04-14', 'Vaisakhi / Vishu / Tamil New Year'],
      ['04-15', 'Bengali New Year / Bohag Bihu'],
      ['05-09', 'Rabindranath Tagore Jayanti'],
      ['07-05', 'Rath Yatra'],
      ['08-15', 'Parsi New Year (Navroz)'],
      ['08-17', 'Raksha Bandhan'],
      ['09-04', 'Ganesh Chaturthi'],
      ['09-12', 'Onam (Thiruvonam)'],
      ['10-06', 'Durga Puja (Saptami)'],
      ['10-07', 'Durga Ashtami'],
      ['10-08', 'Maha Navami'],
      ['10-15', 'Maharishi Valmiki Jayanti'],
      ['10-18', 'Karwa Chauth'],
      ['10-28', 'Naraka Chaturdashi'],
      ['10-30', 'Govardhan Puja'],
      ['10-31', 'Bhai Dooj'],
      ['11-04', 'Chhath Puja'],
      ['11-24', 'Guru Tegh Bahadur Martyrdom Day'],
      ['12-12', 'Hazrat Ali’s Birthday'],
    ],
  },
};

/** Years with a complete list, oldest first. */
export const HOLIDAY_YEARS: readonly number[] = Object.keys(MOVING).map(Number).sort((a, b) => a - b);

const cache = new Map<number, readonly Holiday[]>();

/** A year's holidays by date (public before optional on the same day). */
export function holidaysOf(year: number): readonly Holiday[] {
  const hit = cache.get(year);
  if (hit) return hit;
  const list = (['public', 'optional'] as const).flatMap((kind) =>
    [...Object.entries(FIXED[kind]), ...(MOVING[year]?.[kind] ?? [])].map(([md, name]): Holiday => ({ date: `${year}-${md}`, name, kind })),
  );
  list.sort((a, b) => a.date.localeCompare(b.date) || b.kind.localeCompare(a.kind));
  cache.set(year, list);
  return list;
}

/** Holidays between two dates (inclusive), soonest first. */
export function holidaysBetween(from: IsoDate, to: IsoDate): Holiday[] {
  const out: Holiday[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) out.push(...holidaysOf(y).filter((h) => h.date >= from && h.date <= to));
  return out;
}

export const holidaysOn = (date: IsoDate): Holiday[] => holidaysBetween(date, date);

export const HOLIDAY_LABEL: Record<HolidayKind, string> = { public: 'Public holiday', optional: 'Optional holiday' };
