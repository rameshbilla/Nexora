import { AssistantItem, AssistantReply } from '../models/assistant';
import {
  BankAccount,
  Bill,
  CalendarEventException,
  CalendarEventRow,
  ChitFund,
  ChitInstallment,
  EventCategory,
  InsurancePolicy,
  InterestAccount,
  IsoDate,
  LendingPayment,
  LendingRateChange,
  LendingRecord,
  Loan,
  NetWorthItem,
  Note,
  Paise,
  Reminder,
  SavingsGoal,
  Subscription,
  VaultDocument,
  VaultEntity,
  VaultPerson,
  WarrantyCoverage,
  WarrantyProduct,
} from '../models/domain';
import { DueEvent } from './calendar-events';
import { chitSummary } from './chit';
import { chitName } from './chit-calendar';
import { addDaysIso, addMonthsIso, daysInMonth, diffDays } from './day-math';
import { CATEGORY_INFO, daysAway, EVENT_CATEGORIES, eventTitle, expand, lastOccurrence, nextOccurrence, Occurrence } from './events';
import { summariseByMonth } from './lending-interest';
import { formatInr } from './money';
import { coverEnd } from './warranty';

/**
 * On-device search over everything the app keeps besides money totals: Calendar events
 * (birthdays, anniversaries…), everything due on the Calendar, chits, lending, warranties,
 * the Personal Vault, notes, goals, net worth, interest accounts and personal reminders.
 * Bills, loans, subscriptions, policies and cards are searchable by name too.
 *
 * Names are matched loosely ("Navtej" finds "Navtaj"), so a typo or another spelling still
 * finds the record. Nothing here leaves the phone.
 */
export interface AppSearchData {
  events: readonly CalendarEventRow[];
  eventExceptions: readonly CalendarEventException[];
  /** Everything due on the Calendar between two dates (bills, EMIs, premiums, chits, lending…). */
  dues?: (from: IsoDate, to: IsoDate) => readonly DueEvent[];
  chits: readonly ChitFund[];
  chitInstallments: readonly ChitInstallment[];
  lending: readonly LendingRecord[];
  lendingPayments: readonly LendingPayment[];
  lendingRates: readonly LendingRateChange[];
  warranties: readonly WarrantyProduct[];
  warrantyCoverages: readonly WarrantyCoverage[];
  vaultPersons: readonly VaultPerson[];
  vaultDocuments: readonly VaultDocument[];
  vaultEntities: readonly VaultEntity[];
  notes: readonly Note[];
  goals: readonly SavingsGoal[];
  netWorth: readonly NetWorthItem[];
  interestAccounts: readonly InterestAccount[];
  reminders: readonly Reminder[];
  bills: readonly Bill[];
  loans: readonly Loan[];
  subscriptions: readonly Subscription[];
  policies: readonly InsurancePolicy[];
  bankAccounts: readonly BankAccount[];
}

export interface AppSearchResult {
  reply: AssistantReply;
  /**
   * True when the question is about the Calendar or another area answered here (or names one
   * of its records), so this reply should be used before the money engine's.
   */
  intent: boolean;
  /** Records found. */
  hits: number;
}

type Module = 'event' | 'chit' | 'lending' | 'warranty' | 'vault' | 'note' | 'goal' | 'networth' | 'interest' | 'reminder';
type DocKind = Module | 'person' | 'bill' | 'loan' | 'subscription' | 'policy' | 'card';

interface Doc {
  kind: DocKind;
  label: string;
  detail: string;
  amount: Paise | null;
  link: string | null;
  /** Searchable words. */
  words: string[];
  /** For "when is…": the sentence that answers it. */
  when?: string;
  /** Event category (events and vault birthdays). */
  category?: EventCategory;
}

// ------------------------------------------------------------------------------ words

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’`]/g, "'");

const wordsOf = (...parts: (string | null | undefined)[]) =>
  fold(parts.filter(Boolean).join(' '))
    .replace(/'s\b/g, '')
    .split(/[^a-z0-9ऀ-෿]+/)
    .filter((w) => w.length > 1);

/** Words that are never a name. */
const STOP = new Set(
  (
    'a an the of for on in at to by from with and or is are was were be been will would can could do does did i me my mine our we us you your he she his her him they them their it its this that these those ' +
    'what whats where when which who whom whose why how much many any some all every list show tell find search give get see open please pls kindly about details detail info information ' +
    'date dates day days time next upcoming coming last previous recent latest past future due date age old turning turn years year months month weeks week today tomorrow yesterday tonight ' +
    'have has had there here than then also just only more most status pending remaining left total amount amounts much rs inr rupees paid pay paying payment payments ' +
    'birthday birthdays bday bdays b dob born birth anniversary anniversaries marriage married wedding weddings engagement engagements event events calendar schedule plan plans ' +
    'meeting meetings appointment appointments function functions festival festivals holiday holidays celebration party ' +
    'chit chits chitti chitty fund funds instalment instalments installment installments lent lend lending borrow borrowed borrowing owe owes owed ' +
    'warranty warranties guarantee expiry expire expires expiring expired vault document documents doc docs note notes goal goals reminder reminders ' +
    'net worth asset assets investment investments interest account accounts bank happening ' +
    'bill bills emi emis loan loans card cards subscription subscriptions policy policies insurance premium transaction transactions spend spent spending expense expenses income salary ' +
    'money cash people person someone anyone everyone everybody whom whose name named called number'
  ).split(' '),
);

/** Edit distance, stopping early past `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** How well a typed word matches a record word: 3 same, 2 starts it, 1 close spelling, 0 no. */
export function wordScore(typed: string, word: string): number {
  if (typed === word) return 3;
  if (typed.length >= 3 && word.startsWith(typed)) return 2;
  if (typed.length >= 4 && /^\d+$/.test(typed) === false) {
    const max = typed.length >= 8 ? 2 : 1;
    if (distance(typed, word, max) <= max) return 1;
  }
  return 0;
}

// ------------------------------------------------------------------------------ question

const CATEGORY_WORDS: [RegExp, EventCategory[]][] = [
  [/\b(birthdays?|b'?days?|dob|date of birth|born)\b/, ['birthday']],
  [/\b(anniversar(?:y|ies)|marriage (?:day|date)|wedding (?:day|date))\b/, ['anniversary']],
  [/\bmarriages?\b/, ['anniversary', 'wedding']],
  [/\bweddings?\b/, ['wedding']],
  [/\bengagements?\b/, ['engagement']],
  [/\bfestivals?\b/, ['festival']],
  [/\bholidays?\b/, ['holiday']],
  [/\b(office|meetings?)\b/, ['office']],
  [/\b(medical|doctor|hospital|dentist)\b/, ['medical']],
  [/\b(school|exams?)\b/, ['school']],
  [/\b(family|functions?)\b/, ['family']],
  [/\b(travel|journey)\b/, ['travel']],
];

/** Words that make a question about the Calendar on their own (medical, travel, school do not: they are spending topics too). */
const CALENDAR_Q =
  /\b(birthdays?|b'?days?|dob|date of birth|born|anniversar(?:y|ies)|marriages?|weddings?|engagements?|festivals?|holidays?|meetings?|appointments?|events?|calendar|schedule|celebrations?|what'?s on|whats on|anything on|plans? (?:on|for)|happening)\b/;

const MODULE_Q: [RegExp, Module][] = [
  [/\b(chits?|chitti|chitty|chit ?funds?)\b/, 'chit'],
  [/\b(lent|lend|lending|borrow(?:ed|ing)?|owes?|owed|debtors?|hand ?loan)\b/, 'lending'],
  [/\b(warrant(?:y|ies)|guarantee)\b/, 'warranty'],
  [/\b(vault|aadhaa?r|pan card|pan number|passport|driving licen[cs]e|licen[cs]e|voter id|certificates?|rc book|documents?)\b/, 'vault'],
  [/\bnotes?\b/, 'note'],
  [/\b(goals?|savings goals?)\b/, 'goal'],
  [/\b(net ?worth|assets?|investments?|fixed deposits?|mutual funds?)\b/, 'networth'],
  [/\b(interest accounts?|bank interest|savings interest)\b/, 'interest'],
  [/\breminders?\b/, 'reminder'],
];

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/;
const monthIndex = (s: string) => MONTH_NAMES.findIndex((m) => m.startsWith(s.slice(0, 3)));
const iso = (y: number, m0: number, d: number) => `${y}-${String(m0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

interface Range {
  from: IsoDate;
  to: IsoDate;
  label: string;
}

/** The dates a Calendar question asks about ("today", "next week", "in March", "on 25 Dec"…). */
export function calendarRange(q: string, today: IsoDate): Range | null {
  const y = Number(today.slice(0, 4));
  const m0 = Number(today.slice(5, 7)) - 1;
  const weekday = new Date(`${today}T00:00:00`).getDay();
  const monday = addDaysIso(today, -((weekday + 6) % 7));
  if (/\btoday\b|\btonight\b/.test(q)) return { from: today, to: today, label: 'today' };
  if (/\btomorrow\b/.test(q)) return { from: addDaysIso(today, 1), to: addDaysIso(today, 1), label: 'tomorrow' };
  if (/\byesterday\b/.test(q)) return { from: addDaysIso(today, -1), to: addDaysIso(today, -1), label: 'yesterday' };
  if (/\bthis week\b/.test(q)) return { from: monday, to: addDaysIso(monday, 6), label: 'this week' };
  if (/\bnext week\b/.test(q)) return { from: addDaysIso(monday, 7), to: addDaysIso(monday, 13), label: 'next week' };
  if (/\blast week\b/.test(q)) return { from: addDaysIso(monday, -7), to: addDaysIso(monday, -1), label: 'last week' };
  if (/\bthis month\b/.test(q)) return { from: iso(y, m0, 1), to: iso(y, m0, daysInMonth(y, m0)), label: 'this month' };
  if (/\bnext month\b/.test(q)) {
    const f = addMonthsIso(iso(y, m0, 1), 1);
    const [fy, fm] = [Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1];
    return { from: f, to: iso(fy, fm, daysInMonth(fy, fm)), label: 'next month' };
  }
  if (/\blast month\b/.test(q)) {
    const f = addMonthsIso(iso(y, m0, 1), -1);
    const [fy, fm] = [Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1];
    return { from: f, to: iso(fy, fm, daysInMonth(fy, fm)), label: 'last month' };
  }
  const nd = /\bnext (\d{1,3}) days?\b/.exec(q);
  if (nd) return { from: today, to: addDaysIso(today, Number(nd[1])), label: `the next ${nd[1]} days` };
  if (/\bthis year\b/.test(q)) return { from: today, to: iso(y, 11, 31), label: 'the rest of this year' };

  // A day: "25 dec", "dec 25", "25/12", "25-12-2027", "2027-12-25".
  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(q);
  let day: { y: number | null; m0: number; d: number } | null = m ? { y: +m[1], m0: +m[2] - 1, d: +m[3] } : null;
  if (!day && (m = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/.exec(q))) day = { y: m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : null, m0: +m[2] - 1, d: +m[1] };
  const mon = MONTH_RE.source.slice(2, -2);
  if (!day && (m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${mon}\\.?,?(?:\\s+(\\d{4}))?\\b`).exec(q))) day = { y: m[3] ? +m[3] : null, m0: monthIndex(m[2]), d: +m[1] };
  if (!day && (m = new RegExp(`\\b${mon}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b,?(?:\\s+(\\d{4}))?`).exec(q))) day = { y: m[3] ? +m[3] : null, m0: monthIndex(m[1]), d: +m[2] };
  if (day && day.m0 >= 0 && day.m0 < 12 && day.d >= 1) {
    let yy = day.y ?? y;
    if (day.y === null && iso(yy, day.m0, Math.min(day.d, 28)) < iso(y, m0, 1)) yy += 1;
    if (day.d <= daysInMonth(yy, day.m0)) {
      const d = iso(yy, day.m0, day.d);
      return { from: d, to: d, label: `on ${longDate(d)}` };
    }
  }
  // A month: "in march", "march 2027" (the coming one when no year is given).
  m = new RegExp(`\\b${mon}\\b(?:\\s+(\\d{4}))?`).exec(q);
  if (m && !/\bmay i\b/.test(q)) {
    const mi = monthIndex(m[1]);
    let yy = m[2] ? +m[2] : y;
    if (!m[2] && mi < m0) yy += 1;
    return { from: iso(yy, mi, 1), to: iso(yy, mi, daysInMonth(yy, mi)), label: `in ${MONTH_NAMES[mi][0].toUpperCase()}${MONTH_NAMES[mi].slice(1)} ${yy}` };
  }
  return null;
}

const longFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** "Wed, 3 Mar 2027". */
const longDate = (d: IsoDate) => {
  const parts = Object.fromEntries(longFmt.formatToParts(new Date(`${d}T00:00:00`)).map((p) => [p.type, p.value]));
  return `${parts['weekday']}, ${parts['day']} ${parts['month']} ${parts['year']}`;
};
const away = (d: IsoDate, today: IsoDate) => daysAway(d, today).toLowerCase();

// ------------------------------------------------------------------------------ records

const live = <T extends { deleted_at?: string | null }>(rows: readonly T[]) => rows.filter((r) => !r.deleted_at);

function eventDocs(d: AppSearchData, today: IsoDate): Doc[] {
  const events = live(d.events);
  // A "this and future" edit ends one row and continues in another: show the row that is current.
  const continued = new Set(events.filter((e) => e.series_id).map((e) => e.series_id as string));
  return events
    .filter((ev) => !(continued.has(ev.id) && ev.repeat_until && ev.repeat_until < today))
    .map((ev) => {
      const info = CATEGORY_INFO[ev.category];
      const title = eventTitle(ev);
      const next = nextOccurrence(ev, d.eventExceptions, today, 3);
      const last = next ? null : lastOccurrence(ev, d.eventExceptions, today);
      const o = next ?? last;
      let detail = info?.label ?? 'Event';
      let when = `I found ${title}, but it has no date coming up.`;
      if (o) {
        const badge = o.badge ? ` · ${o.badge}` : '';
        detail = `${info?.label ?? 'Event'} · ${longDate(o.date)} · ${away(o.date, today)}${badge}${ev.start_time ? ` · ${ev.start_time}` : ''}`;
        const repeats = ev.recurrence !== 'none';
        when = next
          ? `${title} is on ${longDate(o.date)} (${away(o.date, today)})${o.badge ? `: ${o.badge}` : ''}.${repeats ? ` It repeats ${ev.recurrence === 'yearly' && ev.repeat_interval === 1 ? 'every year' : ev.recurrence}.` : ''}`
          : `${title} was on ${longDate(o.date)} (${away(o.date, today)}).`;
      }
      return {
        kind: 'event' as const,
        label: title,
        detail,
        amount: null,
        link: `/events/${ev.id}`,
        words: wordsOf(title, ev.title, ev.person_name, ev.person2_name, ev.relationship, info?.label, ev.location, ev.description, ev.notes, ev.contact_name),
        when,
        category: ev.category,
      };
    });
}

/** Next birthday (on or after today) for a date of birth, and the age then. */
function nextBirthday(dob: IsoDate, today: IsoDate): { date: IsoDate; age: number } {
  const y = Number(today.slice(0, 4));
  const [m0, d] = [Number(dob.slice(5, 7)) - 1, Number(dob.slice(8, 10))];
  const on = (yy: number) => iso(yy, m0, Math.min(d, daysInMonth(yy, m0)));
  const date = on(y) >= today ? on(y) : on(y + 1);
  return { date, age: Number(date.slice(0, 4)) - Number(dob.slice(0, 4)) };
}

function personDocs(d: AppSearchData, today: IsoDate): Doc[] {
  return live(d.vaultPersons).map((p) => {
    const name = p.display_name || p.full_name;
    const b = p.date_of_birth ? nextBirthday(p.date_of_birth, today) : null;
    return {
      kind: 'person' as const,
      label: name,
      detail: b ? `Personal Vault · birthday ${longDate(b.date)} · ${away(b.date, today)} · turns ${b.age}` : `Personal Vault · ${p.relationship}`,
      amount: null,
      link: `/vault/people/${p.id}`,
      words: wordsOf(p.display_name, p.full_name, p.relationship),
      when: b ? `${name}'s birthday is on ${longDate(b.date)} (${away(b.date, today)}), turning ${b.age}. Born ${longDate(p.date_of_birth as IsoDate)} (from Personal Vault).` : undefined,
      category: b ? ('birthday' as const) : undefined,
    };
  });
}

function chitDocs(d: AppSearchData, today: IsoDate): Doc[] {
  return live(d.chits).map((c) => {
    const s = chitSummary(c, live(d.chitInstallments), today);
    const left = s.next ? s.next.amountDue - s.next.paid : 0;
    const detail = c.closed || s.completed
      ? `Chit · completed · ${formatInr(s.totalPaid)} paid`
      : s.next
        ? `Chit · next ${formatInr(left)} on ${longDate(s.next.due)} (${away(s.next.due, today)}) · month ${s.next.month} of ${c.months} · ${formatInr(s.remaining)} still to pay${s.overdueCount ? ` · ${s.overdueCount} overdue` : ''}`
        : `Chit · ${s.paidCount} of ${c.months} months paid`;
    return {
      kind: 'chit' as const,
      label: chitName(c.name),
      detail,
      amount: c.closed || s.completed ? null : left || null,
      link: `/chits/${c.id}`,
      words: wordsOf(c.name, c.organizer, c.notes, 'chit'),
      when: s.next && !c.closed ? `Your ${chitName(c.name)} instalment of ${formatInr(left)} is due on ${longDate(s.next.due)} (${away(s.next.due, today)}), month ${s.next.month} of ${c.months}. The last month is ${longDate(c.end_date)}.${s.overdueCount ? ` ${s.overdueCount} earlier ${s.overdueCount === 1 ? 'month is' : 'months are'} overdue (${formatInr(s.overdueAmount)}).` : ''}` : undefined,
    };
  });
}

function lendingDocs(d: AppSearchData, today: IsoDate): Doc[] {
  return live(d.lending).map((r) => {
    const { sum: s } = summariseByMonth(r, d.lendingPayments.filter((p) => p.record_id === r.id), d.lendingRates.filter((x) => x.record_id === r.id), today);
    const verb = r.kind === 'lent' ? 'Lent to' : 'Borrowed from';
    const owes = r.kind === 'lent' ? `${r.person_name} owes you` : `You owe ${r.person_name}`;
    const detail = r.closed_on
      ? `${verb} ${r.person_name} · settled ${longDate(r.closed_on)}`
      : `${owes} ${formatInr(s.state.totalDue)}${s.nextDue ? ` · next ${formatInr(s.nextAmount)} on ${longDate(s.nextDue)}` : ''}${s.overdueAmount ? ` · ${formatInr(s.overdueAmount)} overdue` : ''}`;
    return {
      kind: 'lending' as const,
      label: `${verb} ${r.person_name} · ${formatInr(r.principal)}`,
      detail,
      amount: r.closed_on ? null : s.state.totalDue,
      link: `/lending/${r.id}`,
      words: wordsOf(r.person_name, r.mobile, r.notes, r.kind === 'lent' ? 'lent lend' : 'borrowed borrow'),
      when: s.nextDue && !r.closed_on ? `Next on ${r.person_name}'s ${r.kind === 'lent' ? 'loan' : 'borrowing'}: ${formatInr(s.nextAmount)} on ${longDate(s.nextDue)} (${away(s.nextDue, today)}). ${owes} ${formatInr(s.state.totalDue)} in total.` : undefined,
    };
  });
}

function warrantyDocs(d: AppSearchData, today: IsoDate): Doc[] {
  return live(d.warranties).map((p) => {
    const end = coverEnd(p, live(d.warrantyCoverages).filter((c) => c.product_id === p.id));
    return {
      kind: 'warranty' as const,
      label: [p.brand, p.name].filter(Boolean).join(' '),
      detail: end ? `Warranty ${end >= today ? 'till' : 'ended'} ${longDate(end)} · ${away(end, today)}` : 'Warranty · no expiry date',
      amount: p.purchase_price,
      link: `/warranties/${p.id}`,
      words: wordsOf(p.name, p.brand, p.model_number, p.serial_number, p.vehicle_number ?? '', p.seller_name, p.warranty_provider, p.category),
      when: end ? `The warranty on ${p.name} ${end >= today ? 'ends' : 'ended'} on ${longDate(end)} (${away(end, today)}).` : undefined,
    };
  });
}

function vaultDocs(d: AppSearchData, today: IsoDate): Doc[] {
  const people = new Map(d.vaultPersons.map((p) => [p.id, p.display_name || p.full_name]));
  const docs: Doc[] = live(d.vaultDocuments).map((v) => {
    const owner = v.person_id ? people.get(v.person_id) : undefined;
    const exp = v.expiry_date;
    return {
      kind: 'vault' as const,
      label: v.title || v.doc_type,
      detail: [owner, v.doc_type.replace(/_/g, ' '), v.number_last4 ? `ending ${v.number_last4}` : '', exp ? `${exp >= today ? 'expires' : 'expired'} ${longDate(exp)} (${away(exp, today)})` : ''].filter(Boolean).join(' · '),
      amount: null,
      link: `/vault/doc/${v.id}`,
      words: wordsOf(v.title, v.doc_type.replace(/_/g, ' '), v.description, v.issuing_authority, v.notes, owner, v.category),
      when: exp ? `${v.title || v.doc_type}${owner ? ` (${owner})` : ''} ${exp >= today ? 'expires' : 'expired'} on ${longDate(exp)} (${away(exp, today)}).` : undefined,
    };
  });
  for (const e of live(d.vaultEntities)) {
    docs.push({ kind: 'vault', label: e.title, detail: `Personal Vault · ${e.entity_type}`, amount: null, link: `/vault/group/${e.id}`, words: wordsOf(e.title, e.entity_type, e.notes, ...Object.values(e.details ?? {})) });
  }
  return docs;
}

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function noteDocs(d: AppSearchData): Doc[] {
  return live(d.notes)
    .filter((n) => !n.trashed_at)
    .map((n) => {
      const text = plain(n.content ?? '');
      return {
        kind: 'note' as const,
        label: n.title || text.slice(0, 40) || 'Note',
        detail: `Note · ${text.slice(0, 80) || 'no text'}`,
        amount: null,
        link: `/notes/${n.id}`,
        words: wordsOf(n.title, text.slice(0, 4000), ...(n.tags ?? [])),
        when: n.reminder_at ? `Your note "${n.title}" has a reminder on ${longDate(n.reminder_at.slice(0, 10))}.` : undefined,
      };
    });
}

function moneyDocs(d: AppSearchData, today: IsoDate): Doc[] {
  const out: Doc[] = [];
  for (const g of live(d.goals)) out.push({ kind: 'goal', label: g.name, detail: `Goal · ${formatInr(g.saved_amount)} of ${formatInr(g.target_amount)}${g.target_date ? ` by ${longDate(g.target_date)}` : ''}`, amount: g.target_amount, link: '/finance/money-care', words: wordsOf(g.name, 'goal') });
  for (const n of live(d.netWorth)) out.push({ kind: 'networth', label: n.name, detail: `Net worth · ${n.kind} · ${n.category.replace(/_/g, ' ')}`, amount: n.value, link: '/finance/net-worth', words: wordsOf(n.name, n.category.replace(/_/g, ' '), n.note) });
  for (const a of live(d.interestAccounts)) out.push({ kind: 'interest', label: a.nickname || a.institution, detail: `Interest account · ${a.institution} · ${(a.rate_bps / 100).toFixed(2)}% a year`, amount: null, link: `/bank-interest/${a.id}`, words: wordsOf(a.nickname, a.institution, a.account_type) });
  for (const r of live(d.reminders).filter((x) => x.entity_type === 'personal'))
    out.push({ kind: 'reminder', label: r.title, detail: `Reminder · ${longDate(r.due_date)} · ${r.done ? 'done' : away(r.due_date, today)}`, amount: r.amount, link: '/tabs/calendar', words: wordsOf(r.title, r.subtitle), when: `"${r.title}" is on ${longDate(r.due_date)} (${away(r.due_date, today)}).` });
  for (const b of live(d.bills)) out.push({ kind: 'bill', label: b.name || b.provider, detail: `Bill · ${b.bill_type.replace(/_/g, ' ')} · due ${longDate(b.due_date)} · ${b.status}`, amount: b.expected_amount, link: b.bill_type === 'credit_card' ? `/finance/bills/${b.id}` : `/bills/${b.id}`, words: wordsOf(b.name ?? '', b.provider, b.bill_type.replace(/_/g, ' ')), when: `Your ${b.provider} bill of ${formatInr(b.expected_amount)} is due on ${longDate(b.due_date)} (${away(b.due_date, today)}).` });
  for (const l of live(d.loans)) out.push({ kind: 'loan', label: l.lender, detail: `Loan · EMI ${formatInr(l.emi_amount)} on day ${l.emi_day} · ${l.status}`, amount: l.emi_amount, link: `/finance/loans/${l.id}`, words: wordsOf(l.lender, 'loan emi') });
  for (const s of live(d.subscriptions)) out.push({ kind: 'subscription', label: s.service, detail: `Subscription · renews ${longDate(s.next_renewal)} · ${s.status}`, amount: s.amount, link: null, words: wordsOf(s.service), when: `${s.service} renews on ${longDate(s.next_renewal)} (${away(s.next_renewal, today)}) for ${formatInr(s.amount)}.` });
  for (const p of live(d.policies)) out.push({ kind: 'policy', label: [p.insurer, p.plan_name].filter(Boolean).join(' · '), detail: `Policy · ${String(p.policy_type).replace(/_/g, ' ')} · ${p.status}`, amount: null, link: `/finance/policies/${p.id}`, words: wordsOf(p.insurer, p.plan_name, String(p.policy_type).replace(/_/g, ' ')) });
  for (const a of live(d.bankAccounts)) out.push({ kind: 'card', label: [a.nickname || a.bank_name, a.last4 ? `••${a.last4}` : ''].filter(Boolean).join(' '), detail: `${a.bank_name}`, amount: null, link: null, words: wordsOf(a.nickname, a.bank_name, a.last4) });
  return out;
}

const EVENT_KEYS = EVENT_CATEGORIES.map((c) => c.key);
const KIND_ORDER: DocKind[] = ['event', 'person', 'chit', 'lending', 'warranty', 'vault', 'note', 'reminder', 'goal', 'networth', 'interest', 'bill', 'loan', 'subscription', 'policy', 'card'];

function docsFor(d: AppSearchData, today: IsoDate, module: Module | null, categories: EventCategory[] | null): Doc[] {
  const want = (k: Module) => !module || module === k;
  let docs: Doc[] = [];
  if (want('event')) docs.push(...eventDocs(d, today));
  if (want('event') && (!categories || categories.includes('birthday'))) docs.push(...personDocs(d, today));
  if (!categories) {
    if (want('chit')) docs.push(...chitDocs(d, today));
    if (want('lending')) docs.push(...lendingDocs(d, today));
    if (want('warranty')) docs.push(...warrantyDocs(d, today));
    if (want('vault')) docs.push(...vaultDocs(d, today));
    if (want('note')) docs.push(...noteDocs(d));
    const money = moneyDocs(d, today);
    docs.push(...(module ? money.filter((x) => x.kind === module) : money));
  }
  if (categories) docs = docs.filter((x) => x.category && categories.includes(x.category));
  return docs;
}

/** Records whose words match the typed name words best (all of them when possible). */
function match(tokens: string[], docs: Doc[]): Doc[] {
  const scored = docs
    .map((doc) => {
      let hit = 0;
      let score = 0;
      for (const t of tokens) {
        const best = Math.max(0, ...doc.words.map((w) => wordScore(t, w)));
        if (best) {
          hit++;
          score += best;
        }
      }
      return { doc, hit, score };
    })
    .filter((x) => x.hit > 0);
  if (!scored.length) return [];
  const topHit = Math.max(...scored.map((x) => x.hit));
  const top = scored.filter((x) => x.hit === topHit);
  const topScore = Math.max(...top.map((x) => x.score));
  // Exact spellings win over close ones ("Ravi" should not also list "Rav" and "Ravindra" lookalikes).
  return top
    .filter((x) => x.score >= topScore - (topScore >= 3 * topHit ? 0 : 1))
    .sort((a, b) => b.score - a.score || KIND_ORDER.indexOf(a.doc.kind) - KIND_ORDER.indexOf(b.doc.kind))
    .map((x) => x.doc);
}

const item = (x: Doc): AssistantItem => ({ label: x.label, amount: x.amount, detail: x.detail, link: x.link });
const occItem = (o: Occurrence, today: IsoDate): AssistantItem => ({
  label: o.title,
  amount: null,
  detail: [o.info.label, longDate(o.date), away(o.date, today), o.badge, o.status !== 'upcoming' ? o.status : '', o.event.start_time ?? ''].filter(Boolean).join(' · '),
  link: `/events/${o.event.id}`,
});
const dueItem = (e: DueEvent, today: IsoDate): AssistantItem => ({
  label: e.title,
  amount: e.amount,
  detail: [longDate(e.date), e.status === 'paid' ? 'paid' : e.status === 'overdue' ? 'overdue' : away(e.date, today), e.subtitle].filter(Boolean).join(' · '),
  link: e.link,
});

const MONEY_KINDS = new Set<DocKind>(['bill', 'loan', 'subscription', 'policy', 'card', 'goal', 'networth', 'interest']);
const MONEY_Q = /\b(how much|spent|spend|paid|transactions?|debited|credited|received|expenses?|salary|income)\b/;
const NOUN: Record<EventCategory, [string, string]> = Object.fromEntries(
  EVENT_KEYS.map((k) => [k, k === 'birthday' ? ['birthday', 'birthdays'] : k === 'anniversary' ? ['anniversary', 'anniversaries'] : [CATEGORY_INFO[k].label.toLowerCase(), `${CATEGORY_INFO[k].label.toLowerCase()}s`]]),
) as Record<EventCategory, [string, string]>;

const reply = (answer: string, items: AssistantItem[], suggestions: string[]): AssistantReply => ({ answer, items, total: null, totalLabel: null, suggestions });
const SUGGEST = ['Upcoming birthdays', "What's on this week", 'Chit payments due', 'Who owes me money'];
const MODULE_ONE: Record<Module, string> = { event: 'Calendar event', chit: 'chit', lending: 'lending record', warranty: 'warranty', vault: 'Personal Vault record', note: 'note', goal: 'goal', networth: 'net worth item', interest: 'interest account', reminder: 'reminder' };
const MODULE_LABEL: Record<Module, string> = { event: 'Calendar events', chit: 'chits', lending: 'lending records', warranty: 'warranties', vault: 'Personal Vault records', note: 'notes', goal: 'goals', networth: 'net worth items', interest: 'interest accounts', reminder: 'reminders' };

/**
 * Answers questions about the Calendar and the app's other records. Null when the question
 * names nothing found here (the money engine or the server answers it then).
 */
export function appSearch(question: string, d: AppSearchData, today: IsoDate): AppSearchResult | null {
  const q = fold(question).replace(/\s+/g, ' ').trim();
  if (!q) return null;
  const categories = CATEGORY_WORDS.filter(([re]) => re.test(q)).flatMap(([, c]) => c);
  const calendarQ = CALENDAR_Q.test(q);
  const module: Module | null = calendarQ ? 'event' : (MODULE_Q.find(([re]) => re.test(q))?.[1] ?? null);
  const cats = calendarQ && categories.length ? [...new Set(categories)] : null;
  const range = calendarRange(q, today);
  const rangeWords = range ? wordsOf(range.label) : [];
  const tokens = wordsOf(q).filter((w) => !STOP.has(w) && !rangeWords.includes(w) && !MONTH_NAMES.some((m) => m.startsWith(w) && w.length >= 3) && !/^\d+(st|nd|rd|th)?$/.test(w));
  const asksWhen = /\b(when|what date|which date|which day|date of|how old|age)\b/.test(q);

  // 1. A record by name: "When is Navtej birthday", "Ravi lending", "office chit".
  let missed = '';
  if (tokens.length) {
    const hits = match(tokens, docsFor(d, today, module, cats));
    if (hits.length) {
      const first = hits[0];
      const withWhen = hits.filter((h) => h.when);
      let answer = hits.length === 1 ? (first.when ?? `Found 1 match: ${first.label}.`) : `Found ${hits.length} matches.`;
      if (hits.length > 1 && asksWhen && first.when) answer = `${first.when} ${withWhen.length > 1 ? `There ${hits.length === 2 ? 'is 1 more match' : `are ${hits.length - 1} more matches`} below.` : ''}`.trim();
      // Bills, loans, cards… named in a money question ("Netflix bill this year") stay with the money engine.
      const onlyMoney = hits.every((h) => MONEY_KINDS.has(h.kind));
      const intent = !!module || (!onlyMoney && !MONEY_Q.test(q));
      return { reply: reply(answer, hits.slice(0, 15).map(item), SUGGEST), intent, hits: hits.length };
    }
    if (!module) return null;
    const what = cats ? cats.map((c) => NOUN[c][0]).join(' or ') : MODULE_LABEL[module];
    missed = `I could not find any ${what} for "${tokens.join(' ')}".`;
    // Asked about a name and no dates: say so, then list that area below.
    if (!range && !calendarQ) {
      const docs = docsFor(d, today, module, null);
      return { reply: reply(`${missed}${docs.length ? ` Your ${MODULE_LABEL[module]}:` : ''}`, docs.slice(0, 25).map(item), SUGGEST), intent: true, hits: 0 };
    }
  }

  // 2. The Calendar for some dates: "What's on this week", "birthdays in March", "events tomorrow".
  if (calendarQ) {
    const r = range ?? { from: today, to: addDaysIso(today, cats ? 90 : 30), label: cats ? 'in the next 90 days' : 'in the next 30 days' };
    const occ = expand(live(d.events), d.eventExceptions, r.from, r.to, today).filter((o) => o.status !== 'cancelled' && (!cats || cats.includes(o.event.category)));
    const items: { date: IsoDate; item: AssistantItem }[] = occ.map((o) => ({ date: o.date, item: occItem(o, today) }));
    if (!cats || cats.includes('birthday')) {
      const fromEvents = new Set(occ.filter((o) => o.event.category === 'birthday').map((o) => fold(o.event.person_name).trim()));
      for (const p of live(d.vaultPersons)) {
        if (!p.date_of_birth || fromEvents.has(fold(p.display_name).trim())) continue;
        const b = nextBirthday(p.date_of_birth, r.from);
        if (b.date <= r.to) items.push({ date: b.date, item: { label: `${p.display_name}'s birthday`, amount: null, detail: `Personal Vault · ${longDate(b.date)} · ${away(b.date, today)} · turns ${b.age}`, link: `/vault/people/${p.id}` } });
      }
    }
    const showDues = !cats && !/\bevents?\b/.test(q);
    if (showDues && d.dues) for (const e of d.dues(r.from, r.to)) items.push({ date: e.date, item: dueItem(e, today) });
    items.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
    const noun = cats ? (cats.length === 1 ? NOUN[cats[0]] : ['event', 'events']) : showDues ? ['event or payment', 'events and payments'] : ['event', 'events'];
    const found = items.length
      ? `${items.length === 1 ? `1 ${noun[0]}` : `${items.length} ${noun[1]}`} ${r.label}${items.length > 30 ? ' (first 30 shown)' : ''}.`
      : `No ${noun[1]} ${r.label}.`;
    const answer = missed ? `${missed} ${found}` : found;
    return { reply: reply(answer, items.slice(0, 30).map((x) => x.item), SUGGEST), intent: true, hits: items.length };
  }

  // 3. A whole area: "my chits", "who owes me", "my warranties".
  if (module) {
    const docs = docsFor(d, today, module, null);
    if (module === 'lending' && /\bowes? me|lent\b/.test(q) && !/\bborrow|i owe\b/.test(q)) docs.splice(0, docs.length, ...docs.filter((x) => x.label.startsWith('Lent')));
    if (module === 'lending' && /\bborrow|i owe\b/.test(q)) docs.splice(0, docs.length, ...docs.filter((x) => x.label.startsWith('Borrowed')));
    let answer = docs.length ? `You have ${docs.length} ${docs.length === 1 ? MODULE_ONE[module] : MODULE_LABEL[module]}${docs.length > 25 ? ' (first 25 shown)' : ''}.` : `You have no ${MODULE_LABEL[module]} yet.`;
    if (module === 'lending' && docs.length) {
      const owed = docs.reduce((t, x) => t + (x.amount ?? 0), 0);
      const lent = docs.every((x) => x.label.startsWith('Lent'));
      const borrowed = docs.every((x) => x.label.startsWith('Borrowed'));
      if (lent) answer = `${docs.length === 1 ? '1 person owes' : `${docs.length} loans owe`} you ${formatInr(owed)} in total.`;
      else if (borrowed) answer = `You owe ${formatInr(owed)} in total on ${docs.length === 1 ? '1 loan' : `${docs.length} loans`}.`;
    }
    return { reply: reply(answer, docs.slice(0, 25).map(item), SUGGEST), intent: true, hits: docs.length };
  }
  return null;
}
