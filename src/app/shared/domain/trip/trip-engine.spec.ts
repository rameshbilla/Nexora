import { BalanceExpense, BalanceSettlement, computeBalances, suggestSettlements } from './balances';
import { buildExpense, ExpenseDraft } from './expense-builder';
import { convert, convertParts, distribute, parseAmount } from './money';
import { byCategory, findDuplicates, ReportExpense } from './reports';
import { computeSplit, percentToBps, sharesToUnits, validatePayers } from './split';
import { decideReplay, dedupeQueue } from './sync';

const R = (rupees: number) => Math.round(rupees * 100);
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

let seq = 0;
function expense(amount: number, payers: Record<string, number>, splits: Record<string, number>, extra: Partial<BalanceExpense> = {}): BalanceExpense {
  seq++;
  return {
    id: `e${seq}`,
    amount_base: amount,
    payers: Object.entries(payers).map(([member_id, amount_base]) => ({ member_id, amount_base, status: 'paid' as const })),
    splits: Object.entries(splits).map(([member_id, share_base]) => ({ member_id, share_base })),
    ...extra,
  };
}
function settlement(from: string, to: string, amount: number, status: BalanceSettlement['status'] = 'completed'): BalanceSettlement {
  seq++;
  return { id: `s${seq}`, from_member_id: from, to_member_id: to, amount_base: amount, status };
}
const equalSplit = (amount: number, ids: string[]) => {
  const r = computeSplit(amount, 'equal', ids.map((memberId) => ({ memberId })));
  if (!r.ok) throw new Error(r.error);
  return Object.fromEntries(r.lines.map((l) => [l.memberId, l.share]));
};
const net = (sheet: ReturnType<typeof computeBalances>) => Object.fromEntries(sheet.members.map((m) => [m.memberId, m.net]));

describe('trip money primitives', () => {
  it('distributes without losing or creating money, ties to the earliest', () => {
    expect(distribute(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(distribute(10, [1, 0, 1])).toEqual([5, 0, 5]);
    expect(distribute(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(sum(distribute(1_000_003, [7, 13, 29, 1]))).toBe(1_000_003);
    expect(() => distribute(100, [0, 0])).toThrow();
  });

  it('parses amounts into minor units', () => {
    expect(parseAmount('1,234.5')).toBe(123450);
    expect(parseAmount('₹ 99')).toBe(9900);
    expect(parseAmount('1.234')).toBeNull();
    expect(parseAmount('500', 'JPY')).toBe(500);
    expect(parseAmount('-5')).toBeNull();
  });
});

describe('splitting', () => {
  it('equal split, with the rounding paisa going to the first participants', () => {
    const r = computeSplit(R(100), 'equal', [{ memberId: 'a' }, { memberId: 'b' }, { memberId: 'c' }]);
    expect(r.ok && r.lines.map((l) => l.share)).toEqual([3334, 3333, 3333]);
  });

  it('unequal / custom amount split must add up exactly', () => {
    const ok = computeSplit(R(1000), 'exact', [{ memberId: 'a', value: R(700) }, { memberId: 'b', value: R(300) }]);
    expect(ok.ok && ok.lines.map((l) => l.share)).toEqual([R(700), R(300)]);
    const short = computeSplit(R(1000), 'exact', [{ memberId: 'a', value: R(700) }, { memberId: 'b', value: R(200) }]);
    expect(short.ok).toBe(false);
    expect(!short.ok && short.error).toContain('100');
  });

  it('percentage split must total 100% and rounds exactly', () => {
    const r = computeSplit(R(999.99), 'percent', [
      { memberId: 'a', value: percentToBps('33.33')! },
      { memberId: 'b', value: percentToBps('33.33')! },
      { memberId: 'c', value: percentToBps('33.34')! },
    ]);
    expect(r.ok).toBe(true);
    expect(r.ok && sum(r.lines.map((l) => l.share))).toBe(R(999.99));
    expect(computeSplit(R(100), 'percent', [{ memberId: 'a', value: 5000 }, { memberId: 'b', value: 4000 }]).ok).toBe(false);
    expect(percentToBps('100.5')).toBeNull();
  });

  it('share-based split: 2 : 1 : 1', () => {
    const r = computeSplit(R(4000), 'shares', [
      { memberId: 'a', value: sharesToUnits('2')! },
      { memberId: 'b', value: sharesToUnits('1')! },
      { memberId: 'c', value: sharesToUnits('1')! },
    ]);
    expect(r.ok && r.lines.map((l) => l.share)).toEqual([R(2000), R(1000), R(1000)]);
    expect(computeSplit(R(100), 'shares', [{ memberId: 'a', value: 0 }]).ok).toBe(false);
  });

  it('excluded members simply do not appear in the split', () => {
    const r = computeSplit(R(900), 'equal', [{ memberId: 'a' }, { memberId: 'c' }]);
    expect(r.ok && r.lines.map((l) => l.memberId)).toEqual(['a', 'c']);
    expect(computeSplit(R(900), 'equal', []).ok).toBe(false);
  });

  it('validates multiple payers', () => {
    expect(validatePayers(R(1000), [{ memberId: 'a', amount: R(600) }, { memberId: 'b', amount: R(400) }])).toBeNull();
    expect(validatePayers(R(1000), [{ memberId: 'a', amount: R(600) }])).toContain('short');
    expect(validatePayers(R(1000), [{ memberId: 'a', amount: R(600) }, { memberId: 'a', amount: R(400) }])).toContain('twice');
  });
});

describe('balances and settlements', () => {
  // The Goa example from the brief: total ₹16,000 shared by 4 (₹4,000 each).
  const goa = () => [
    expense(R(10_000), { rahul: R(10_000) }, equalSplit(R(10_000), ['rahul', 'amit', 'priya', 'kiran'])),
    expense(R(2_000), { amit: R(2_000) }, equalSplit(R(2_000), ['rahul', 'amit', 'priya', 'kiran'])),
    expense(R(4_000), { priya: R(4_000) }, equalSplit(R(4_000), ['rahul', 'amit', 'priya', 'kiran'])),
  ];
  const members = ['rahul', 'amit', 'priya', 'kiran'];

  it('computes net balances from records (Goa example)', () => {
    const sheet = computeBalances(members, goa(), []);
    expect(net(sheet)).toEqual({ rahul: R(6000), amit: R(-2000), priya: 0, kiran: R(-4000) });
    expect(sheet.totalCounted).toBe(R(16_000));
    expect(sum(sheet.members.map((m) => m.net))).toBe(0);
  });

  it('suggests the minimum practical transfers', () => {
    const t = suggestSettlements(computeBalances(members, goa(), []).members, members);
    expect(t).toEqual([
      { from: 'amit', to: 'rahul', amount: R(2000) },
      { from: 'kiran', to: 'rahul', amount: R(4000) },
    ]);
  });

  it('is fully settled after both suggested payments are completed', () => {
    const sheet = computeBalances(members, goa(), [settlement('amit', 'rahul', R(2000)), settlement('kiran', 'rahul', R(4000))]);
    expect(sheet.members.every((m) => m.net === 0)).toBe(true);
    expect(suggestSettlements(sheet.members)).toEqual([]);
  });

  it('supports partial and multiple settlements against one balance; pending ones do not count', () => {
    const sheet = computeBalances(members, goa(), [settlement('kiran', 'rahul', R(1000)), settlement('kiran', 'rahul', R(1500)), settlement('kiran', 'rahul', R(1500), 'pending')]);
    const k = sheet.members.find((m) => m.memberId === 'kiran')!;
    expect(k.net).toBe(R(-1500));
    expect(k.pendingOut).toBe(R(1500));
    expect(net(sheet)['rahul']).toBe(R(3500));
  });

  it('disputed and cancelled settlements do not count, and reimbursements are not expenses', () => {
    const sheet = computeBalances(members, goa(), [settlement('amit', 'rahul', R(2000), 'disputed'), settlement('kiran', 'rahul', R(4000), 'cancelled')]);
    expect(net(sheet)['rahul']).toBe(R(6000));
    expect(sheet.totalCounted).toBe(R(16_000));
  });

  it('handles multiple payers on one expense', () => {
    const e = expense(R(3000), { a: R(2000), b: R(1000) }, equalSplit(R(3000), ['a', 'b', 'c']));
    expect(net(computeBalances(['a', 'b', 'c'], [e], []))).toEqual({ a: R(1000), b: 0, c: R(-1000) });
  });

  it('one member paying for selected participants only', () => {
    const e = expense(R(1000), { a: R(1000) }, equalSplit(R(1000), ['b', 'c']));
    expect(net(computeBalances(['a', 'b', 'c'], [e], []))).toEqual({ a: R(1000), b: R(-500), c: R(-500) });
  });

  it('does not count recorded-but-unpaid expenses', () => {
    const e = expense(R(6000), { a: R(6000) }, equalSplit(R(6000), ['a', 'b']));
    const unpaid = { ...e, payers: e.payers.map((p) => ({ ...p, status: 'pending' as const })) };
    const sheet = computeBalances(['a', 'b'], [unpaid], []);
    expect(net(sheet)).toEqual({ a: 0, b: 0 });
    expect(sheet.totalUnpaid).toBe(R(6000));
    expect(sheet.members.find((m) => m.memberId === 'b')!.unpaidShare).toBe(R(3000));
  });

  it('expense corrections: edits replace the old figures, deletes drop out, nothing is counted twice', () => {
    const original = expense(R(1000), { a: R(1000) }, equalSplit(R(1000), ['a', 'b']));
    const corrected = { ...original, amount_base: R(1200), payers: [{ member_id: 'a', amount_base: R(1200), status: 'paid' as const }], splits: Object.entries(equalSplit(R(1200), ['a', 'b'])).map(([member_id, share_base]) => ({ member_id, share_base })) };
    expect(net(computeBalances(['a', 'b'], [corrected], []))).toEqual({ a: R(600), b: R(-600) });
    expect(net(computeBalances(['a', 'b'], [corrected, corrected], []))).toEqual({ a: R(600), b: R(-600) });
    expect(net(computeBalances(['a', 'b'], [{ ...corrected, deleted_at: '2026-12-01T00:00:00Z' }], []))).toEqual({ a: 0, b: 0 });
  });

  it('excludes inconsistent expenses and reports them', () => {
    const bad = expense(R(1000), { a: R(900) }, { a: R(500), b: R(500) });
    const sheet = computeBalances(['a', 'b'], [bad], []);
    expect(sheet.issues).toHaveLength(1);
    expect(sum(sheet.members.map((m) => m.net))).toBe(0);
  });

  it('keeps removed members with history in the balances', () => {
    // "ravi" was removed from the trip after paying; the caller only lists active members.
    const e = expense(R(900), { ravi: R(900) }, equalSplit(R(900), ['ravi', 'a', 'b']));
    const sheet = computeBalances(['a', 'b'], [e], []);
    expect(net(sheet)['ravi']).toBe(R(600));
    expect(sum(sheet.members.map((m) => m.net))).toBe(0);
  });

  it('rounding: ₹100 among 3 still balances to exactly zero', () => {
    const e = expense(R(100), { a: R(100) }, equalSplit(R(100), ['a', 'b', 'c']));
    const sheet = computeBalances(['a', 'b', 'c'], [e], []);
    expect(net(sheet)).toEqual({ a: 6666, b: -3333, c: -3333 });
    const t = suggestSettlements(sheet.members, ['a', 'b', 'c']);
    expect(sum(t.map((x) => x.amount))).toBe(6666);
  });

  it('property: random trips always net to zero and suggestions clear every balance', () => {
    let s = 42;
    const rand = (n: number) => ((s = (s * 1103515245 + 12345) % 2 ** 31), s % n);
    for (let trip = 0; trip < 200; trip++) {
      const ids = Array.from({ length: 2 + rand(6) }, (_, i) => `m${i}`);
      const exps: BalanceExpense[] = [];
      for (let k = 0; k < 1 + rand(8); k++) {
        const amount = 1 + rand(5_000_00);
        const payer = ids[rand(ids.length)];
        const parts = ids.filter(() => rand(3) > 0);
        const who = parts.length ? parts : [ids[0]];
        exps.push(expense(amount, { [payer]: amount }, equalSplit(amount, who)));
      }
      const sheet = computeBalances(ids, exps, []);
      expect(sum(sheet.members.map((m) => m.net))).toBe(0);
      const transfers = suggestSettlements(sheet.members, ids);
      expect(transfers.length).toBeLessThanOrEqual(Math.max(0, ids.length - 1));
      const after = computeBalances(ids, exps, transfers.map((t) => settlement(t.from, t.to, t.amount)));
      expect(after.members.every((m) => m.net === 0)).toBe(true);
    }
  });
});

describe('multiple currencies', () => {
  it('converts with the stored rate, half-to-even', () => {
    expect(convert(10_000, '83.25', 'USD', 'INR')).toBe(832_500); // $100 → ₹8,325
    expect(convert(1_000, '0.56', 'JPY', 'INR')).toBe(56_000); // ¥1000 → ₹560
    expect(convert(100, '0.5', 'USD', 'INR')).toBe(50);
    // Half-to-even: 0.5 paise → 0, 1.5 → 2, 2.5 → 2
    expect(convert(1, '0.5', 'USD', 'INR')).toBe(0);
    expect(convert(3, '0.5', 'USD', 'INR')).toBe(2);
    expect(convert(5, '0.5', 'USD', 'INR')).toBe(2);
    expect(() => convert(100, '2', 'INR', 'INR')).toThrow();
  });

  it('converted parts still add up to the converted whole', () => {
    const r = convertParts([3333, 3333, 3334], '83.2457', 'USD', 'INR');
    expect(sum(r.parts)).toBe(r.total);
  });

  it('builds a foreign-currency expense whose base payers and shares balance exactly', () => {
    const draft: ExpenseDraft = {
      amount: 10_001,
      currency: 'USD',
      baseCurrency: 'INR',
      fxRate: '83.2457',
      payers: [
        { memberId: 'a', amount: 6_000, status: 'paid', paidAt: '2026-12-01T10:00:00Z', method: 'card', reference: null },
        { memberId: 'b', amount: 4_001, status: 'paid', paidAt: '2026-12-01T10:00:00Z', method: 'cash', reference: null },
      ],
      splitMethod: 'exact',
      participants: [
        { memberId: 'a', value: 5_000 },
        { memberId: 'b', value: 2_500 },
        { memberId: 'c', value: 2_501 },
      ],
    };
    const r = buildExpense(draft);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.expense.amount_base).toBe(convert(10_001, '83.2457', 'USD', 'INR'));
    expect(sum(r.expense.payers.map((p) => p.amount_base))).toBe(r.expense.amount_base);
    expect(sum(r.expense.splits.map((p) => p.share_base))).toBe(r.expense.amount_base);
    expect(r.expense.splits.map((s) => s.input)).toEqual([5_000, 2_500, 2_501]); // original inputs kept
    expect(r.expense.fx_rate).toBe('83.2457');
  });

  it('requires a payment date for paid payers and rejects bad rates', () => {
    const base: ExpenseDraft = {
      amount: R(500), currency: 'INR', baseCurrency: 'INR', fxRate: '1', splitMethod: 'equal', participants: [{ memberId: 'a' }],
      payers: [{ memberId: 'a', amount: R(500), status: 'paid', paidAt: null, method: 'upi', reference: null }],
    };
    expect(buildExpense(base).ok).toBe(false);
    expect(buildExpense({ ...base, payers: [{ ...base.payers[0], status: 'pending' }] }).ok).toBe(true);
    expect(buildExpense({ ...base, currency: 'USD', fxRate: 'abc', payers: [{ ...base.payers[0], status: 'pending' }] }).ok).toBe(false);
  });
});

describe('duplicates and offline sync', () => {
  const existing: ReportExpense[] = [
    { ...expense(R(2400), { a: R(2400) }, { a: R(1200), b: R(1200) }), title: 'Dinner at Fisherman’s Wharf', category: 'food', spent_at: '2026-12-02T20:00:00+05:30' },
  ];

  it('flags likely duplicate expenses before saving', () => {
    expect(findDuplicates({ title: 'dinner wharf', amount_base: R(2400), spent_at: '2026-12-02T21:30:00+05:30', payerIds: ['a'] }, existing)).toHaveLength(1);
    expect(findDuplicates({ title: 'dinner', amount_base: R(2400), spent_at: '2026-12-03T21:30:00+05:30', payerIds: ['a'] }, existing)).toHaveLength(0);
    expect(findDuplicates({ title: 'dinner', amount_base: R(2400), spent_at: '2026-12-02T21:30:00+05:30', payerIds: ['c'] }, existing)).toHaveLength(0);
  });

  it('category report sums base amounts', () => {
    expect(byCategory(existing)).toEqual([{ key: 'food', amount: R(2400), count: 1 }]);
    expect(byCategory(existing, 'b')).toEqual([{ key: 'food', amount: R(1200), count: 1 }]);
  });

  it('duplicate submissions are applied once', () => {
    const q = [
      { kind: 'create' as const, entityId: 'x', idempotencyKey: 'k1' },
      { kind: 'create' as const, entityId: 'x', idempotencyKey: 'k1' },
    ];
    expect(dedupeQueue(q)).toHaveLength(1);
    expect(decideReplay(q[0], null, new Set(['k1']))).toEqual({ action: 'skip', reason: 'already_applied' });
    expect(decideReplay(q[0], null, new Set())).toEqual({ action: 'apply' });
  });

  it('offline edits conflict when the server copy changed or was deleted', () => {
    const server = { id: 'x', version: 3, deleted: false, idempotencyKey: 'k0' };
    expect(decideReplay({ kind: 'update', entityId: 'x', idempotencyKey: 'k2', baseVersion: 3 }, server, new Set())).toEqual({ action: 'apply' });
    expect(decideReplay({ kind: 'update', entityId: 'x', idempotencyKey: 'k3', baseVersion: 2 }, server, new Set())).toEqual({ action: 'conflict', reason: 'changed_on_server' });
    expect(decideReplay({ kind: 'update', entityId: 'x', idempotencyKey: 'k4', baseVersion: 3 }, { ...server, deleted: true }, new Set())).toEqual({ action: 'conflict', reason: 'deleted_on_server' });
    expect(decideReplay({ kind: 'delete', entityId: 'x', idempotencyKey: 'k5', baseVersion: 3 }, { ...server, deleted: true }, new Set())).toEqual({ action: 'skip', reason: 'already_deleted' });
  });
});
