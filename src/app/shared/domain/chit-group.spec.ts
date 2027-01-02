import { describe, expect, it } from 'vitest';
import { chitCalc, ChitGroup, chitReport, ChitRules, chitView, dueRows, dueStateOf, eligibilityText, endDate, parseMembers, planCycles, PortalChit, rulesText } from './chit-group';
import { PortalCustomer, portalOverview, remindersFor } from './portal';

const R: ChitRules = { scheme_type: 'auction', discount_method: 'bid', discount_amount: 0, commission_type: 'percent', commission_bps: 500, commission_amount: 0, dividend_method: 'after_commission', dividend_to: 'all', dividend_use: 'next_month', payout_method: 'less_discount',
  round_to: 100, max_discount_bps: 4000, allow_mismatch: false, once: true, no_overdue: false, min_paid: 0, cutoff_days: 0, current_month: false, grace_days: 2, note: '' };
const calc = (o: Partial<ChitRules>, discount: number, div: number | null = null, pay: number | null = null, n = 4) => chitCalc(1_00_000_00, n, discount, { ...R, ...o }, div, pay);

describe('chit money rules', () => {
  // The same cases are checked against chit_calc() in the database test.
  it('shares discount less commission, and the parts add up to the value', () => {
    expect(calc({}, 20_000_00)).toMatchObject({ commission: 5_000_00, dividend_each: 3_750_00, net_payout: 80_000_00, left_over: 0 });
  });
  it('shares the full discount when commission comes from the payout', () => {
    expect(calc({ dividend_method: 'full_discount', payout_method: 'less_discount_commission' }, 20_000_00)).toMatchObject({ dividend_each: 5_000_00, net_payout: 75_000_00, left_over: 0 });
  });
  it('rounds dividends down and shows what is left over', () => {
    expect(calc({ commission_type: 'none' }, 10_000_00, null, null, 3)).toMatchObject({ dividend_each: 3_333_00, left_over: 1_00 });
  });
  it('uses the admin’s figures only where the rule says so, and never pays out more than the pot', () => {
    expect(calc({ dividend_method: 'manual', payout_method: 'manual' }, 0)).toEqual({ error: 'Enter the dividend for each member.' });
    expect(calc({ dividend_method: 'manual', payout_method: 'manual' }, 0, 1_000_00, 91_000_00)).toMatchObject({ left_over: 0 });
    expect(calc({ dividend_method: 'manual', payout_method: 'manual' }, 0, 1_000_00, 91_000_01)).toHaveProperty('error');
  });
  it('refuses a discount outside the rules', () => {
    for (const r of [calc({}, 40_000_01), calc({}, 4_000_00), calc({ discount_method: 'none' }, 1), calc({ discount_method: 'fixed', discount_amount: 5 }, 6), calc({ max_discount_bps: null }, 1_00_000_00)]) expect(r).toHaveProperty('error');
  });
  it('describes the rules without leaving out the money', () => {
    expect(rulesText(R).join(' ')).toContain('5% of the chit value');
    expect(eligibilityText({ ...R, min_paid: 3 })).toContain('At least 3 instalments paid.');
  });
});

describe('chit months', () => {
  it('keeps the day in short months and never falls before the start', () => {
    const p = planCycles({ start_date: '2027-01-10', months: 3, due_day: 5, auction_day: 31, installment: 1 });
    expect(p.map((c) => [c.month, c.due_date, c.auction_date])).toEqual([['2027-01-01', '2027-01-10', '2027-01-31'], ['2027-02-01', '2027-02-05', '2027-02-28'], ['2027-03-01', '2027-03-05', '2027-03-31']]);
    expect(endDate('2027-01-10', 3)).toBe('2027-04-09');
  });
  it('is overdue only after the grace days', () => {
    const s = (today: string, paid = 0) => dueStateOf(100, paid, '2027-01-05', today, 2);
    expect([s('2026-12-31'), s('2027-01-01'), s('2027-01-07'), s('2027-01-08'), s('2027-01-07', 50), s('2027-02-01', 100)]).toEqual(['upcoming', 'pending', 'pending', 'overdue', 'partly', 'paid']);
  });
});

function group(): ChitGroup {
  const base = { start_date: '2026-11-01', months: 2, due_day: 5, auction_day: 20, installment: 50_000_00 };
  const cycles = planCycles(base).map((c, i) => ({ ...c, id: `c${i + 1}`, group_id: 'G' }));
  const member = (i: number) => ({ id: `m${i}`, group_id: 'G', member_no: i, member_code: `G-0${i}`, full_name: `M${i}`, mobile: '', email: '', address: '', joined_on: '2026-11-01', nominee_name: '', nominee_relation: '', nominee_mobile: '', notes: '', customer_id: null, login: null });
  const pay = (id: string, m: string, c: string, amount: number, status: 'active' | 'reversed' = 'active') => ({ id, group_id: 'G', member_id: m, cycle_id: c, amount, paid_on: '2026-11-04', method: 'upi' as const, reference: '', notes: '', status, reversal_reason: '', created_at: '2026-11-04T10:00:00Z' });
  const c = calc({}, 20_000_00, null, null, 2);
  if ('error' in c) throw new Error(c.error);
  return { ...base, id: 'G', name: 'G', code: 'G', description: '', chit_value: 1_00_000_00, members_count: 2, end_date: '2026-12-31', rules: R, terms: '', foreman_name: '', reg_status: 'exempt', reg_number: '', reg_authority: '', reg_date: null, reg_commencement: '', reg_note: '', status: 'active', status_reason: '', activated_at: null, created_at: '', blocks: [],
    members: [member(1), member(2)], cycles, requests: [], payments: [pay('p1', 'm1', 'c1', 50_000_00), pay('p2', 'm2', 'c1', 20_000_00), pay('p3', 'm2', 'c1', 30_000_00, 'reversed')],
    results: [{ id: 'r1', group_id: 'G', cycle_id: 'c1', member_id: 'm2', result_date: '2026-11-20', method: 'open_auction', discount: c.discount, commission: c.commission, dividend_total: c.dividend_total, dividend_each: c.dividend_each, dividend_members: ['m1', 'm2'], net_payout: c.net_payout, calc: c, remarks: '', status: 'published', published_at: '', version: 1, correction_reason: '', corrected_at: null, payout_status: 'pending', payout_date: null, payout_method: '', payout_reference: '' }] };
}

describe('chit reports', () => {
  it('takes the dividend off the next month and ignores reversed payments', () => {
    const rows = dueRows(group(), '2026-12-06');
    expect(rows.map((r) => [r.member.id, r.cycle.month_no, r.due, r.left, r.state])).toEqual([['m1', 1, 50_000_00, 0, 'paid'], ['m2', 1, 50_000_00, 30_000_00, 'overdue'], ['m1', 2, 42_500_00, 42_500_00, 'pending'], ['m2', 2, 42_500_00, 42_500_00, 'pending']]);
  });
  it('adds up what was collected, is pending and is overdue, inside the dates', () => {
    const r = chitReport([group()], '2026-12-06', '2026-11-01', '2026-12-31');
    expect([r.collected, r.pending, r.overdue, r.lifted.length]).toEqual([70_000_00, 85_000_00, 30_000_00, 1]);
    expect(r.months).toEqual([{ month: '2026-11', due: 1_00_000_00, collected: 70_000_00 }, { month: '2026-12', due: 85_000_00, collected: 0 }]);
    expect(chitReport([group()], '2026-12-06', '2026-12-01', '2026-12-31').collected).toBe(0);
  });
});

describe('importing members', () => {
  it('reads plain lines and sheets with headings, quotes included', () => {
    expect(parseMembers('Kiran, 9000000001\nSita\t9000000002').rows).toEqual([{ full_name: 'Kiran', mobile: '9000000001' }, { full_name: 'Sita', mobile: '9000000002' }].map((r) => ({ ...r, email: '' })));
    expect(parseMembers('Mobile,Name,Address\n9,"Rao, K","1 ""A"" St"').rows).toEqual([{ mobile: '9', full_name: 'Rao, K', address: '1 "A" St' }]);
    expect(parseMembers('Name,Mobile\n,9').error).toBe('Line 2 has no name.');
    expect(parseMembers(' ').error).toContain('Paste');
  });
});

const chit = (o: { paid?: number[] } = {}): PortalChit => {
  const g = group();
  return { group: g, member: g.members[0], payments: [], requests: [], cycles: g.cycles.map((c, i) => ({ ...c, dividend: 0, due: c.installment, paid: o.paid?.[i] ?? 0, chosen: null, block: null, result: null, selection: 'none' as const })) };
};
describe('a member’s own chit', () => {
  it('separates overdue, pending now and later months', () => {
    const v = chitView(chit(), '2026-11-10');
    expect([v.pending, v.overdue, v.remaining, v.pendingCount]).toEqual([50_000_00, 50_000_00, 1_00_000_00, 2]);
    expect(v.next).toEqual({ date: '2026-12-05', amount: 50_000_00, month_no: 2 });
  });
  it('reminds about the instalment and the lifting date, without amounts, once per stage', () => {
    const c = { id: 'C', agreements: [], loans: [], chits: [chit()] } as Pick<PortalCustomer, 'id' | 'agreements' | 'loans' | 'chits'>;
    const at = (d: string) => remindersFor(c, { days_before: [3], on_due_day: true, overdue_every: 3 }, d);
    expect(at('2026-11-02').map((n) => n.kind)).toEqual(['chit_upcoming']);
    expect(at('2026-11-05').map((n) => n.kind)).toEqual(['chit_due']);
    expect(at('2026-11-18').map((n) => n.kind)).toEqual(['chit_overdue', 'chit_lifting']);
    expect(at('2026-11-17')[1].key).toBe(at('2026-11-18')[1].key);
    expect(JSON.stringify(at('2026-11-18'))).not.toMatch(/50,?000|₹/);
    expect(remindersFor({ ...c, chits: undefined }, { days_before: [3], on_due_day: true, overdue_every: 3 }, '2026-11-05')).toEqual([]);
  });
  it('works with a server that does not send chits yet', () => {
    expect(portalOverview([{ roles: ['tenant'], agreements: [], loans: [], receipts: [] } as unknown as PortalCustomer], '2026-11-05').chits).toEqual([]);
  });
});
