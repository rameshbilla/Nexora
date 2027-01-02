import { BILL_STATUS_LABEL, BillView } from '../../../shared/domain/bill-status';
import { BillAnalytics, billTitle, categoryOf, isOverdue, isRecurring, maskedRef, payMethodLabel, pendingOf } from '../../../shared/domain/bills-manager';
import { longDate } from '../../../shared/domain/dates';
import { XlsxCell, XlsxSheet } from '../../../shared/domain/xlsx';
import { BillCategory } from '../../../shared/models/domain';
import { PdfSection, pdfInr } from '../../money/shared/finance-export';
import { PaymentRow } from './bills-manager.service';

/** The report's content for PDF and Excel: the same bills and totals the Analytics screen shows. */
export interface BillReport {
  views: readonly BillView[];
  payments: readonly PaymentRow[];
  cats: readonly BillCategory[];
  a: BillAnalytics;
}

const monthName = (ym: string) => `${ym.slice(5)}/${ym.slice(0, 4)}`;
const status = (v: BillView) => (isOverdue(v) ? 'Overdue' : v.status === 'paid' || v.status === 'partially_paid' || v.status === 'cancelled' ? BILL_STATUS_LABEL[v.status] : 'Unpaid');

export function reportPdf(r: BillReport): PdfSection[] {
  const t = r.a.totals;
  const col = (label: string, width: number, right = false) => ({ label, width, align: right ? ('right' as const) : ('left' as const) });
  return [
    { title: 'Summary', pairs: [['Total bills', pdfInr(t.total)], ['Paid', pdfInr(t.paid)], ['Pending', pdfInr(t.pending)], ['Overdue', pdfInr(t.overdue)], ['Recurring', pdfInr(r.a.recurring)], ['One-time', pdfInr(r.a.oneTime)]] },
    { title: 'By category', columns: [col('Category', 0.6), col('Share', 0.15, true), col('Amount', 0.25, true)], rows: r.a.categories.map((c) => [c.name, `${c.pct}%`, pdfInr(c.amount)]) },
    { title: 'By month', columns: [col('Month', 0.4), col('Billed', 0.3, true), col('Paid', 0.3, true)], rows: r.a.months.filter((m) => m.billed).map((m) => [monthName(m.ym), pdfInr(m.billed), pdfInr(m.paid)]) },
    {
      title: 'Bills', columns: [col('Due', 0.13), col('Bill', 0.25), col('Category', 0.19), col('Status', 0.13), col('Amount', 0.15, true), col('Pending', 0.15, true)],
      rows: r.views.map((v) => [longDate(v.bill.due_date), billTitle(v.bill), categoryOf(v.bill, r.cats)?.name ?? '', status(v), pdfInr(v.bill.expected_amount), pdfInr(pendingOf(v))]),
    },
  ];
}

export function reportXlsx(r: BillReport): XlsxSheet[] {
  const t = r.a.totals;
  const money = (p: number): XlsxCell => ({ money: p });
  return [
    { name: 'Summary', rows: [['Item', 'Amount (INR)'], ['Total bills', money(t.total)], ['Paid', money(t.paid)], ['Pending', money(t.pending)], ['Overdue', money(t.overdue)], ['Recurring', money(r.a.recurring)], ['One-time', money(r.a.oneTime)]] },
    {
      name: 'Bills',
      rows: [
        ['Bill', 'Category', 'Provider', 'Consumer number', 'Billing date', 'Due date', 'Type', 'Status', 'Amount (INR)', 'Paid (INR)', 'Pending (INR)', 'Notes'],
        ...r.views.map((v): XlsxCell[] => [billTitle(v.bill), categoryOf(v.bill, r.cats)?.name ?? '', v.bill.provider, maskedRef(v.bill.consumer_ref_last4), v.bill.billing_date ?? '', v.bill.due_date, isRecurring(v.bill) ? 'Recurring' : 'One-time', status(v), money(v.bill.expected_amount), money(v.paidAmount), money(pendingOf(v)), v.bill.notes ?? '']),
      ],
    },
    { name: 'Payments', rows: [['Paid on', 'Bill', 'Method', 'Reference', 'Amount (INR)', 'Notes'], ...r.payments.map((p): XlsxCell[] => [longDate(p.payment.paid_at), billTitle(p.view.bill), payMethodLabel(p.payment.method), p.payment.reference ?? '', money(p.payment.paid_amount), p.payment.notes ?? ''])] },
    { name: 'Categories', rows: [['Category', 'Amount (INR)', 'Share %'], ...r.a.categories.map((c): XlsxCell[] => [c.name, money(c.amount), c.pct])] },
    { name: 'Months', rows: [['Month', 'Billed (INR)', 'Paid (INR)'], ...r.a.months.map((m): XlsxCell[] => [m.ym, money(m.billed), money(m.paid)])] },
  ];
}
