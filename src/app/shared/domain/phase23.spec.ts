import { BankAccount, Loan, SavingsGoal } from '../models/domain';
import { findAnomalies } from './anomalies';
import { buildMonthReport } from './monthly-report';
import { detectSubscriptions } from './recurring';
import { txn } from './testing/factories';
import { goalProgress, netWorth } from './wealth';

const today = new Date(2026, 11, 1, 10); // 1 Dec 2026
const at = (y: number, m: number, d: number, h = 10) => new Date(y, m, d, h).toISOString();

describe('subscription detection', () => {
  it('finds monthly services from two payments, others from three', () => {
    const txns = [
      txn({ counterparty: 'NETFLIX', amount: 649_00, txn_at: at(2026, 9, 1) }),
      txn({ counterparty: 'Netflix', amount: 649_00, txn_at: at(2026, 10, 1) }),
      txn({ counterparty: 'Cult Fit', amount: 1_500_00, txn_at: at(2026, 9, 5) }),
      txn({ counterparty: 'Ravi Kumar', amount: 2_000_00, txn_at: at(2026, 9, 10) }),
      txn({ counterparty: 'Ravi Kumar', amount: 2_000_00, txn_at: at(2026, 10, 10) }),
      txn({ counterparty: 'Local Tiffin', amount: 3_000_00, txn_at: at(2026, 8, 3) }),
      txn({ counterparty: 'Local Tiffin', amount: 3_050_00, txn_at: at(2026, 9, 3) }),
      txn({ counterparty: 'Local Tiffin', amount: 3_000_00, txn_at: at(2026, 10, 2) }),
    ];
    const found = detectSubscriptions(txns, [], today);
    const names = found.map((f) => f.service);
    expect(names).toContain('Netflix');
    expect(names).toContain('Local Tiffin');
    expect(names).not.toContain('Ravi Kumar'); // only two payments and not a known service
    const nf = found.find((f) => f.service === 'Netflix')!;
    expect(nf).toMatchObject({ cycle: 'monthly', amount: 649_00, nextRenewal: '2026-12-01', yearly: 649_00 * 12 });
  });

  it('skips services already saved, irregular payments and stopped ones', () => {
    const nf = [txn({ counterparty: 'Netflix', amount: 649_00, txn_at: at(2026, 9, 1) }), txn({ counterparty: 'Netflix', amount: 649_00, txn_at: at(2026, 10, 1) })];
    const existing = [{ id: 's', user_id: 'u', created_at: '', updated_at: '', service: 'Netflix', amount: 649_00, cycle: 'monthly' as const, next_renewal: '2026-12-01', active: true, status: 'confirmed' as const }];
    expect(detectSubscriptions(nf, existing, today)).toHaveLength(0);
    const irregular = [5, 9, 30].map((d) => txn({ counterparty: 'Spotify', amount: 119_00, txn_at: at(2026, 10, d) }));
    expect(detectSubscriptions(irregular, [], today)).toHaveLength(0);
    const stopped = [txn({ counterparty: 'Hotstar', amount: 299_00, txn_at: at(2026, 3, 1) }), txn({ counterparty: 'Hotstar', amount: 299_00, txn_at: at(2026, 4, 1) })];
    expect(detectSubscriptions(stopped, [], today)).toHaveLength(0);
  });
});

describe('unusual spending', () => {
  it('flags possible double charges and large payments', () => {
    const usual = Array.from({ length: 12 }, (_, i) => txn({ counterparty: `Shop ${i}`, amount: 400_00, txn_at: at(2026, 9, 1 + i) }));
    const list = [
      ...usual,
      txn({ id: 'd1', counterparty: 'Amazon', amount: 1_299_00, txn_at: at(2026, 10, 29, 10) }),
      txn({ id: 'd2', counterparty: 'AMAZON', amount: 1_299_00, txn_at: at(2026, 10, 29, 11) }),
      txn({ id: 'big', counterparty: 'Croma', amount: 45_000_00, txn_at: at(2026, 10, 28) }),
    ];
    const a = findAnomalies(list, [], today);
    expect(a.find((x) => x.kind === 'duplicate')?.transactionId).toBe('d2');
    expect(a.find((x) => x.kind === 'large')?.transactionId).toBe('big');
  });

  it('flags a weekly category spike', () => {
    const cats = [{ id: 'food', user_id: null, name: 'Food & Dining', kind: 'expense' as const, icon: '', color: 'orange' as const }];
    const base = Array.from({ length: 8 }, (_, w) => txn({ category_id: 'food', amount: 500_00, counterparty: `R${w}`, txn_at: new Date(today.getTime() - (10 + w * 7) * 86_400_000).toISOString() }));
    const spike = [txn({ category_id: 'food', amount: 2_500_00, counterparty: 'Party', txn_at: at(2026, 10, 29) })];
    const a = findAnomalies([...base, ...spike], cats, today);
    expect(a.find((x) => x.kind === 'spike')?.title).toContain('Food & Dining');
  });
});

describe('monthly report', () => {
  it('summarises income, spending, categories and highlights against last month', () => {
    const cats = [{ id: 'food', user_id: null, name: 'Food & Dining', kind: 'expense' as const, icon: '', color: 'orange' as const }];
    const r = buildMonthReport(
      new Date(2026, 10, 1),
      {
        transactions: [
          txn({ direction: 'credit', amount: 50_000_00, counterparty: 'Salary', txn_at: at(2026, 10, 1) }),
          txn({ amount: 6_000_00, category_id: 'food', counterparty: 'Swiggy', txn_at: at(2026, 10, 5) }),
          txn({ amount: 4_000_00, counterparty: 'Uber', txn_at: at(2026, 10, 6) }),
          txn({ amount: 2_000_00, category_id: 'food', counterparty: 'Swiggy', txn_at: at(2026, 9, 5) }),
        ],
        expenses: [],
        categories: cats,
      },
      today,
    );
    expect(r).toMatchObject({ income: 50_000_00, expenses: 10_000_00, saved: 40_000_00, savingsRate: 80, expenseChangePct: 400 });
    expect(r.categories[0]).toMatchObject({ name: 'Food & Dining', amount: 6_000_00, previous: 2_000_00, changePct: 200, sharePct: 60 });
    expect(r.payees[0]).toMatchObject({ name: 'Swiggy', count: 1 });
    expect(r.dailyAverage).toBe(Math.round(10_000_00 / 30));
    expect(r.highlights.join(' ')).toContain('80%');
  });
});

describe('savings goals and net worth', () => {
  const goal = (p: Partial<SavingsGoal>): SavingsGoal => ({ id: 'g', user_id: 'u', created_at: new Date(2026, 5, 1).toISOString(), updated_at: '', name: 'Goa trip', target_amount: 60_000_00, saved_amount: 30_000_00, target_date: '2027-05-31', ...p });

  it('works out the monthly amount and whether the goal is on track', () => {
    const p = goalProgress(goal({}), today);
    expect(p.state).toBe('on_track');
    expect(p.monthsLeft).toBe(6);
    expect(p.perMonth).toBe(5_000_00);
    expect(goalProgress(goal({ saved_amount: 5_000_00 }), today).state).toBe('behind');
    expect(goalProgress(goal({ saved_amount: 60_000_00 }), today).state).toBe('done');
    expect(goalProgress(goal({ target_date: '2026-10-01' }), today).state).toBe('overdue');
  });

  it('adds bank balances once, goals and manual assets; subtracts card dues and loans', () => {
    const acct = (p: Partial<BankAccount>): BankAccount => ({ id: 'x', user_id: 'u', created_at: '', updated_at: '', bank_name: 'HDFC Bank', account_type: 'savings', last4: '4521', nickname: null, is_own: true, credit_limit: null, opening_balance: 0, ...p });
    const accounts = [acct({ id: 'sv' }), acct({ id: 'dc', account_type: 'debit_card', last4: '7788', account_last4: '4521' }), acct({ id: 'cc', account_type: 'credit_card', last4: '9001' })];
    const loan = { id: 'l', user_id: 'u', created_at: '', updated_at: '', lender: 'SBI', loan_type: 'home', account_last4: '1111', principal: 0, interest_rate_bps: 850, emi_amount: 0, emi_day: 5, tenure_months: 240, start_date: '2024-01-01', outstanding: 20_00_000_00, status: 'confirmed' } as unknown as Loan;
    const nw = netWorth({
      accounts,
      balances: new Map([['sv', 1_00_000_00], ['dc', 1_00_000_00]]),
      cardDues: new Map([['cc', 15_000_00]]),
      loans: [loan],
      goals: [goal({})],
      items: [{ id: 'fd', user_id: 'u', created_at: '', updated_at: '', kind: 'asset', category: 'fd', name: 'SBI FD', value: 2_00_000_00, note: '' }],
    });
    expect(nw.totalAssets).toBe(1_00_000_00 + 30_000_00 + 2_00_000_00);
    expect(nw.totalLiabilities).toBe(15_000_00 + 20_00_000_00);
    expect(nw.netWorth).toBe(nw.totalAssets - nw.totalLiabilities);
  });
});
