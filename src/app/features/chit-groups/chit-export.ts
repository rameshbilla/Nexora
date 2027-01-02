import { CHIT_PAY_LABEL, ChitReport, DUE_LABEL, METHOD_NAME, monthName, REQUEST_STATUS } from '../../shared/domain/chit-group';
import { longDate } from '../../shared/domain/dates';
import { XlsxCell, XlsxSheet } from '../../shared/domain/xlsx';
import { PdfSection, pdfInr } from '../money/shared/finance-export';

const col = (label: string, width: number, right = false) => ({ label, width, align: right ? ('right' as const) : ('left' as const) });
const unpaid = (r: ChitReport) => r.rows.filter((d) => d.left > 0 && d.state !== 'upcoming');
const ym = (m: string) => monthName(`${m}-01`);

export function chitPdf(r: ChitReport): PdfSection[] {
  return [
    { title: 'Summary', pairs: [['Chit groups', String(r.groups.total)], ['Active', String(r.groups.active)], ['Completed', String(r.groups.completed)], ['Members', String(r.members.total)], ['In active groups', String(r.members.active)], ['Collected', pdfInr(r.collected)], ['Pending', pdfInr(r.pending)], ['Overdue', pdfInr(r.overdue)], ['Payouts published', pdfInr(r.lifted.reduce((s, x) => s + x.result.net_payout, 0))]] },
    { title: 'By month', columns: [col('Month', 0.34), col('Due', 0.33, true), col('Collected', 0.33, true)], rows: r.months.map((m) => [ym(m.month), pdfInr(m.due), pdfInr(m.collected)]) },
    { title: 'Pending and overdue', columns: [col('Member', 0.26), col('Group', 0.24), col('Due date', 0.18), col('Left', 0.17, true), col('Status', 0.15, true)], rows: unpaid(r).map((d) => [d.member.full_name, d.group.code, longDate(d.cycle.due_date), pdfInr(d.left), DUE_LABEL[d.state].label]) },
    { title: 'Lifting and payouts', columns: [col('Month', 0.13), col('Group', 0.15), col('Member', 0.22), col('Discount', 0.17, true), col('Payout', 0.18, true), col('Payment', 0.15, true)], rows: r.lifted.map((x) => [monthName(x.cycle.month), x.group.code, x.member.full_name, pdfInr(x.result.discount), pdfInr(x.result.net_payout), x.result.payout_status === 'paid' ? 'Paid' : 'Pending']) },
    { title: 'Lifting requests', columns: [col('Asked on', 0.18), col('Member', 0.27), col('Group', 0.18), col('For', 0.17), col('Status', 0.2)], rows: r.requests.map((x) => [longDate(x.request.created_at.slice(0, 10)), x.member.full_name, x.group.code, monthName(x.cycle.month), REQUEST_STATUS[x.request.status].label]) },
  ];
}

export function chitXlsx(r: ChitReport): XlsxSheet[] {
  const money = (p: number): XlsxCell => ({ money: p });
  return [
    { name: 'Summary', rows: [['Item', 'Value'], ['Chit groups', r.groups.total], ['Active groups', r.groups.active], ['Completed groups', r.groups.completed], ['Members', r.members.total], ['Members in active groups', r.members.active], ['Collected (INR)', money(r.collected)], ['Pending (INR)', money(r.pending)], ['Overdue (INR)', money(r.overdue)]] },
    { name: 'Months', rows: [['Month', 'Due (INR)', 'Collected (INR)'], ...r.months.map((m): XlsxCell[] => [ym(m.month), money(m.due), money(m.collected)])] },
    { name: 'Instalments', rows: [['Group', 'Member no.', 'Member', 'Month', 'Due date', 'Dividend (INR)', 'Due (INR)', 'Paid (INR)', 'Left (INR)', 'Status'], ...r.rows.map((d): XlsxCell[] => [d.group.code, d.member.member_no, d.member.full_name, monthName(d.cycle.month), d.cycle.due_date, money(d.dividend), money(d.due), money(d.paid), money(d.left), DUE_LABEL[d.state].label])] },
    { name: 'Payments', rows: [['Paid on', 'Group', 'Member', 'For month', 'Method', 'Reference', 'Amount (INR)', 'Notes'], ...r.payments.map((p): XlsxCell[] => [p.payment.paid_on, p.group.code, p.member.full_name, monthName(p.cycle.month), CHIT_PAY_LABEL[p.payment.method], p.payment.reference, money(p.payment.amount), p.payment.notes])] },
    { name: 'Lifting', rows: [['Month', 'Group', 'Member no.', 'Member', 'Date', 'Method', 'Discount (INR)', 'Commission (INR)', 'Dividend each (INR)', 'Net payout (INR)', 'Payout', 'Paid on', 'Reference'], ...r.lifted.map((x): XlsxCell[] => [monthName(x.cycle.month), x.group.code, x.member.member_no, x.member.full_name, x.result.result_date, METHOD_NAME[x.result.method], money(x.result.discount), money(x.result.commission), money(x.result.dividend_each), money(x.result.net_payout), x.result.payout_status === 'paid' ? 'Paid' : 'Pending', x.result.payout_date ?? '', x.result.payout_reference])] },
    { name: 'Requests', rows: [['Asked on', 'Group', 'Member', 'For month', 'Reason', 'Status', 'Remarks'], ...r.requests.map((x): XlsxCell[] => [x.request.created_at.slice(0, 10), x.group.code, x.member.full_name, monthName(x.cycle.month), x.request.reason, REQUEST_STATUS[x.request.status].label, x.request.admin_remarks])] },
  ];
}
