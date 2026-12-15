import { CalendarEventRow, ChitFund, LendingRecord, Subscription, VaultPerson } from '../models/domain';
import { appSearch, AppSearchData, calendarRange, wordScore } from './app-search';
import { DueEvent } from './calendar-events';
import { DEFAULT_SUGGESTIONS } from './assistant-engine';

const own = { user_id: 'u', created_at: '', updated_at: '', deleted_at: null };
const ev = (o: Partial<CalendarEventRow>): CalendarEventRow =>
  ({
    ...own, id: 'e1', category: 'birthday', title: '', start_date: '1995-03-03', end_date: null, all_day: true, start_time: null, end_time: null, description: '', location: '',
    contact_name: '', contact_phone: null, notes: '', person_name: 'Navtaj', person2_name: '', relationship: 'friend', year_known: true, recurrence: 'yearly', repeat_interval: 1,
    repeat_weekdays: [], repeat_until: null, repeat_count: null, status: null, reminders_on: true, remind_days: [0], remind_time: '09:00', series_id: null, ...o,
  }) as CalendarEventRow;
const chit = (o: Partial<ChitFund> = {}): ChitFund =>
  ({
    ...own, id: 'c1', name: 'Office', organizer: 'Sri Chits', chit_value: 300_000_00, months: 30, installment: 10_000_00, start_date: '2026-01-05', end_date: '2028-06-05', due_day: 5,
    members: 30, my_member_no: null, payout_month: null, payout_amount: null, payout_date: null, auction_notes: '', notes: '', remind_days: [], reminders_on: false, closed: false, ...o,
  }) as ChitFund;
const loan = (o: Partial<LendingRecord> = {}): LendingRecord =>
  ({
    ...own, id: 'r1', kind: 'lent', person_name: 'Ravi', mobile: null, notes: '', reminders_on: false, closed_on: null, principal: 100_000_00, rate_bps: 200, method: 'simple',
    frequency: 'monthly', start_date: '2026-09-15', due_date: null, schedule: 'monthly_interest', tenure_months: null, ...o,
  }) as LendingRecord;

const data = (o: Partial<AppSearchData> = {}): AppSearchData => ({
  events: [], eventExceptions: [], chits: [], chitInstallments: [], lending: [], lendingPayments: [], lendingRates: [], warranties: [], warrantyCoverages: [],
  vaultPersons: [], vaultDocuments: [], vaultEntities: [], notes: [], goals: [], netWorth: [], interestAccounts: [], reminders: [], bills: [], loans: [], subscriptions: [],
  policies: [], bankAccounts: [], ...o,
});
const today = '2026-12-15';

describe('app search', () => {
  it('matches names loosely: a close spelling still finds the record', () => {
    expect(wordScore('navtej', 'navtaj')).toBe(1);
    expect(wordScore('nav', 'navtaj')).toBe(2);
    expect(wordScore('ravi', 'ravi')).toBe(3);
    expect(wordScore('ram', 'ravi')).toBe(0);
  });

  it('"When is Navtej birthday" answers with the next date of the Navtaj birthday event', () => {
    const r = appSearch('When is Navtej birthday', data({ events: [ev({})] }), today)!;
    expect(r.intent).toBe(true);
    expect(r.hits).toBe(1);
    expect(r.reply.answer).toContain('Navtaj’s birthday is on');
    expect(r.reply.answer).toContain('3 Mar 2027');
    expect(r.reply.answer).toContain('32nd birthday');
    expect(r.reply.items[0].link).toBe('/events/e1');
  });

  it('finds birthdays saved in the Personal Vault too, and says when a name is not found', () => {
    const person = { ...own, id: 'p1', display_name: 'Amma', full_name: 'Lakshmi', relationship: 'mother', date_of_birth: '1965-01-10' } as unknown as VaultPerson;
    const d = data({ events: [ev({})], vaultPersons: [person] });
    expect(appSearch("amma's birthday", d, today)!.reply.answer).toContain('10 Jan 2027');
    const missing = appSearch('When is Zubin birthday', d, today)!;
    expect(missing.reply.answer).toContain('could not find any birthday for "zubin"');
    expect(missing.reply.items.map((i) => i.label)).toEqual(["Amma's birthday", 'Navtaj’s birthday']);
    const upcoming = appSearch('upcoming birthdays', d, today)!;
    expect(upcoming.reply.items.map((i) => i.label)).toEqual(["Amma's birthday", 'Navtaj’s birthday']);
  });

  it('lists the Calendar for a day or a period, with what is due', () => {
    const due = { id: 'b1', date: '2026-12-20', kind: 'bill', entityId: 'b1', title: 'Airtel bill', subtitle: '', amount: 599_00, status: 'upcoming', paidOn: null, icon: '', color: '', link: '/finance/bills/b1' } as unknown as DueEvent;
    const d = data({ events: [ev({ id: 'm', category: 'office', title: 'Team meeting', start_date: '2026-12-20', recurrence: 'none', person_name: '' })], dues: () => [due] });
    const r = appSearch("What's on 20 Dec", d, today)!;
    expect(r.reply.items.map((i) => i.label)).toEqual(['Team meeting', 'Airtel bill']);
    expect(calendarRange('birthdays in march', today)).toEqual({ from: '2027-03-01', to: '2027-03-31', label: 'in March 2027' });
    expect(calendarRange('events next week', today)?.from).toBe('2026-12-21');
  });

  it('finds chits and lending by name, and lists who owes you', () => {
    const d = data({ chits: [chit()], lending: [loan(), loan({ id: 'r2', kind: 'borrowed', person_name: 'Kiran' })] });
    const c = appSearch('office chit', d, today)!;
    expect(c.reply.items[0]).toMatchObject({ label: 'Office chit', link: '/chits/c1' });
    expect(c.reply.items[0].detail).toContain('month 13 of 30');
    expect(c.reply.items[0].detail).toContain('12 overdue');
    expect(appSearch('Ravi', d, today)!.reply.items[0].link).toBe('/lending/r1');
    expect(appSearch('who owes me money', d, today)!.reply.items.map((i) => i.link)).toEqual(['/lending/r1']);
  });

  it('leaves money questions to the money engine', () => {
    const netflix = { ...own, id: 's1', service: 'Netflix', amount: 649_00, next_renewal: '2027-01-02', status: 'active' } as unknown as Subscription;
    const d = data({ subscriptions: [netflix], events: [ev({})] });
    expect(appSearch('Netflix bill this year', d, today)?.intent).toBe(false);
    expect(appSearch('Spending this month', d, today)).toBeNull();
    expect(appSearch('How much did I spend on food last month', d, today)).toBeNull();
    for (const q of [...DEFAULT_SUGGESTIONS, 'Latest OTP', 'My credit cards', 'Recent transactions', 'Trip expenses', 'Salary last month', 'Messages from HDFC']) {
      expect([q, appSearch(q, d, today)?.intent ?? false]).toEqual([q, false]);
    }
  });
});
