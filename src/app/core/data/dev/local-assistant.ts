/**
 * DEVELOPMENT-ONLY stand-in for the `financial-assistant` Edge Function. It answers the
 * same set of questions with the same deterministic calculations the server tools run,
 * so the chat screen can be exercised without Claude or Supabase.
 */
import { AssistantReply } from '../../../shared/models/assistant';
import { Row, TableName } from '../../../shared/models/domain';
import { computeBillStatus, isOpen } from '../../../shared/domain/bill-status';
import { daysBetween, fromIsoDate, relativeDue, shortDate } from '../../../shared/domain/dates';
import { nextEmiDate } from '../../../shared/domain/loan-math';
import { formatInr } from '../../../shared/domain/money';
import { bankWise, monthSummary } from '../../../shared/domain/summary';

type Db = { [K in TableName]: Row<K>[] };

const SUGGESTIONS = ['Show my expenses', 'Next EMI?', 'My savings', 'Pending bills', 'Subscriptions total', 'Expiring policies'];

export function answerLocally(question: string, db: Db, today: Date = new Date()): AssistantReply {
  const q = question.toLowerCase();
  const live = <T extends { deleted_at?: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);

  if (/bill|pending|due/.test(q) && !/emi|loan/.test(q)) {
    const open = live(db.bills)
      .map((b) => computeBillStatus(b, db.bill_payments, today))
      .filter((v) => isOpen(v.status) && v.daysToDue >= 0 && v.daysToDue <= 31)
      .sort((a, b) => a.daysToDue - b.daysToDue);
    const total = open.reduce((s, v) => s + v.bill.expected_amount - v.paidAmount, 0);
    return {
      answer: open.length ? 'Here are your pending bills this month:' : 'You have no pending bills in the next 31 days.',
      items: open.map((v) => ({ label: v.bill.provider, amount: v.bill.expected_amount - v.paidAmount, detail: relativeDue(v.bill.due_date, today) })),
      total: open.length ? total : null,
      totalLabel: open.length ? 'Total' : null,
      suggestions: ['Show my expenses', 'Next EMI?', 'My savings'],
    };
  }

  if (/emi|loan/.test(q)) {
    const next = live(db.loans)
      .map((l) => ({ l, due: nextEmiDate(l, today) }))
      .filter((x): x is { l: Row<'loans'>; due: string } => x.due !== null)
      .sort((a, b) => a.due.localeCompare(b.due));
    if (!next.length) return { answer: 'You have no active loans.', items: [], total: null, totalLabel: null, suggestions: SUGGESTIONS };
    const first = next[0];
    return {
      answer: `Your next EMI is ${first.l.lender} ${first.l.loan_type} loan, due ${shortDate(first.due)}.`,
      items: next.map(({ l, due }) => ({ label: `${l.lender} · ${l.loan_type} loan`, amount: l.emi_amount, detail: relativeDue(due, today) })),
      total: next.reduce((s, x) => s + x.l.emi_amount, 0),
      totalLabel: 'Monthly EMIs',
      suggestions: ['Pending bills', 'My savings'],
    };
  }

  if (/subscri/.test(q)) {
    const subs = live(db.subscriptions).filter((s) => s.active && s.status === 'confirmed');
    const monthly = subs.reduce((s, x) => s + (x.cycle === 'monthly' ? x.amount : x.cycle === 'yearly' ? Math.round(x.amount / 12) : x.cycle === 'quarterly' ? Math.round(x.amount / 3) : x.amount * 4), 0);
    return {
      answer: `You have ${subs.length} active subscriptions.`,
      items: subs.map((s) => ({ label: s.service, amount: s.amount, detail: `${s.cycle} · renews ${shortDate(s.next_renewal)}` })),
      total: monthly,
      totalLabel: 'About per month',
      suggestions: ['Pending bills', 'Show my expenses'],
    };
  }

  if (/polic|insur|expir|renew/.test(q)) {
    const pols = live(db.insurance_policies)
      .filter((p) => p.renewal_date && daysBetween(today, fromIsoDate(p.renewal_date)) <= 90)
      .sort((a, b) => (a.renewal_date ?? '').localeCompare(b.renewal_date ?? ''));
    return {
      answer: pols.length ? 'These policies renew in the next 90 days:' : 'No policy renews in the next 90 days.',
      items: pols.map((p) => ({ label: `${p.plan_name} · ${p.insurer}`, amount: p.premium, detail: `Renews ${shortDate(p.renewal_date!)}` })),
      total: null,
      totalLabel: null,
      suggestions: ['Pending bills', 'Next EMI?'],
    };
  }

  if (/bank/.test(q)) {
    const rows = bankWise(today, db.transactions, db.bank_accounts);
    return {
      answer: 'Spending by bank account this month:',
      items: rows.map((r) => ({ label: r.label, amount: r.expense, detail: `Income ${formatInr(r.income)}` })),
      total: rows.reduce((s, r) => s + r.expense, 0),
      totalLabel: 'Total spent',
      suggestions: ['Show my expenses', 'My savings'],
    };
  }

  if (/sav|income|earn|spend|spent|expense/.test(q)) {
    const s = monthSummary(today, db.transactions, db.expenses);
    return {
      answer: 'This month so far:',
      items: [
        { label: 'Income', amount: s.income, detail: 'Salary, refunds and other credits' },
        { label: 'Expenses', amount: s.expenses, detail: 'Excludes transfers between your own accounts' },
      ],
      total: s.savings,
      totalLabel: 'Savings',
      suggestions: ['Show bank-wise expenses', 'Pending bills'],
    };
  }

  if (/refund/.test(q)) {
    const refunds = live(db.transactions).filter((t) => t.direction === 'credit' && /refund/i.test(`${t.counterparty} ${t.description}`));
    return {
      answer: refunds.length ? 'Refunds received recently:' : 'I could not find a refund in your transactions.',
      items: refunds.map((t) => ({ label: t.counterparty, amount: t.amount, detail: shortDate(t.txn_at) })),
      total: null,
      totalLabel: null,
      suggestions: SUGGESTIONS.slice(0, 3),
    };
  }

  return {
    answer: 'I can answer questions about your bills, EMIs, spending, income, savings, subscriptions, policies and refunds. Try one of these:',
    items: [],
    total: null,
    totalLabel: null,
    suggestions: SUGGESTIONS,
  };
}
