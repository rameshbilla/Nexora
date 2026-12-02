import { csvBlob } from '../../core/native/file-export';
import { monthLabel } from '../../shared/domain/dates';
import { formatInr } from '../../shared/domain/money';
import { MonthReport } from '../../shared/domain/monthly-report';
import { Transaction } from '../../shared/models/domain';

/** "INR 1,234.50": the standard PDF fonts have no ₹ glyph. */
function pdfMoney(p: number): string {
  return `INR ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(p / 100)}`;
}

function plain(p: number): string {
  return (p / 100).toFixed(2);
}

/** Every transaction of the month, for a spreadsheet (amounts as plain numbers so they sum). */
export function reportCsv(txns: readonly Transaction[], label: (t: Transaction) => string, category: (id: string | null) => string, account: (id: string | null) => string): Blob {
  const rows: string[][] = [['Date', 'Time', 'Type', 'Description', 'Category', 'Account / card', 'Mode', 'Amount (INR)', 'Reference', 'Status']];
  for (const t of [...txns].sort((a, b) => a.txn_at.localeCompare(b.txn_at))) {
    const d = new Date(t.txn_at);
    rows.push([
      d.toLocaleDateString('en-CA'),
      d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      t.is_self_transfer ? 'Transfer' : t.direction === 'credit' ? 'Income' : 'Expense',
      label(t),
      category(t.category_id),
      account(t.bank_account_id),
      t.channel.toUpperCase(),
      (t.direction === 'credit' ? '' : '-') + plain(t.amount),
      t.reference ?? '',
      t.status,
    ]);
  }
  return csvBlob(rows);
}

/** Plain-text summary to share on WhatsApp / email. */
export function reportText(r: MonthReport): string {
  const lines = [
    `Nexora money report: ${monthLabel(r.month)}`,
    `Income ${formatInr(r.income)} · Spent ${formatInr(r.expenses)} · ${r.saved >= 0 ? 'Saved' : 'Overspent'} ${formatInr(Math.abs(r.saved))}`,
    '',
    ...r.highlights.map((h) => `• ${h}`),
    '',
    'Top categories:',
    ...r.categories.slice(0, 5).map((c) => `• ${c.name}: ${formatInr(c.amount)} (${c.sharePct}%)`),
  ];
  return lines.join('\n');
}

export async function reportPdf(r: MonthReport, label: (t: Transaction) => string): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  let y = M;
  const ensure = (h: number) => {
    if (y + h > H - M) {
      doc.addPage();
      y = M;
    }
  };
  const text = (s: string, x: number, size = 10, bold = false, align: 'left' | 'right' = 'left') => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.text(s, x, y, { align });
  };
  const heading = (s: string) => {
    ensure(30);
    y += 14;
    text(s, M, 13, true);
    y += 6;
    doc.setDrawColor(91, 63, 228);
    doc.setLineWidth(1);
    doc.line(M, y, W - M, y);
    y += 16;
  };
  const table = (cols: { label: string; x: number; align?: 'left' | 'right'; w?: number }[], rows: string[][]) => {
    ensure(20);
    cols.forEach((c) => text(c.label, c.x, 9, true, c.align));
    y += 14;
    for (const row of rows) {
      ensure(16);
      cols.forEach((c, i) => text(c.w ? (doc.splitTextToSize(row[i] ?? '', c.w)[0] as string) : (row[i] ?? ''), c.x, 9, false, c.align));
      y += 14;
    }
  };
  // The ₹ sign is not in the PDF font.
  const clean = (s: string) => s.replace(/₹/g, 'INR ');

  doc.setTextColor(23, 21, 58);
  text(`Money report: ${monthLabel(r.month)}`, M, 20, true);
  y += 16;
  text(`Generated ${new Date().toLocaleString('en-IN')} · from your bank alerts and entries in Nexora`, M, 8);
  y += 8;

  heading('Summary');
  table(
    [{ label: 'Income', x: M }, { label: 'Spent', x: M + 130 }, { label: r.saved >= 0 ? 'Saved' : 'Overspent', x: M + 260 }, { label: 'Savings rate', x: M + 390 }],
    [[pdfMoney(r.income), pdfMoney(r.expenses), pdfMoney(Math.abs(r.saved)), r.savingsRate === null ? '-' : `${r.savingsRate}%`]],
  );
  y += 4;
  table(
    [{ label: 'Last month: income', x: M }, { label: 'Last month: spent', x: M + 130 }, { label: 'Spending change', x: M + 260 }, { label: 'Daily average', x: M + 390 }],
    [[pdfMoney(r.previous.income), pdfMoney(r.previous.expenses), r.expenseChangePct === null ? '-' : `${r.expenseChangePct > 0 ? '+' : ''}${r.expenseChangePct}%`, pdfMoney(r.dailyAverage)]],
  );

  if (r.highlights.length) {
    heading('Highlights');
    for (const h of r.highlights) {
      for (const line of doc.splitTextToSize(`• ${clean(h)}`, W - 2 * M) as string[]) {
        ensure(14);
        text(line, M, 10);
        y += 14;
      }
    }
  }

  heading('Spending by category');
  table(
    [{ label: 'Category', x: M, w: 200 }, { label: 'Share', x: M + 260, align: 'right' }, { label: 'Last month', x: M + 370, align: 'right' }, { label: 'This month', x: W - M, align: 'right' }],
    r.categories.map((c) => [c.name, `${c.sharePct}%`, pdfMoney(c.previous), pdfMoney(c.amount)]),
  );

  if (r.budgets.length) {
    heading('Budgets');
    table(
      [{ label: 'Budget', x: M, w: 200 }, { label: 'Limit', x: M + 300, align: 'right' }, { label: 'Used', x: M + 380, align: 'right' }, { label: 'Spent', x: W - M, align: 'right' }],
      r.budgets.map((b) => [b.name, pdfMoney(b.limit), `${b.pct}%`, pdfMoney(b.spent)]),
    );
  }

  heading('Top payees');
  table([{ label: 'Payee', x: M, w: 300 }, { label: 'Payments', x: M + 380, align: 'right' }, { label: 'Amount', x: W - M, align: 'right' }], r.payees.map((p) => [p.name, String(p.count), pdfMoney(p.amount)]));

  heading('Biggest spends');
  table(
    [{ label: 'Date', x: M }, { label: 'Description', x: M + 70, w: 320 }, { label: 'Amount', x: W - M, align: 'right' }],
    r.biggest.map((t) => [new Date(t.txn_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), label(t), pdfMoney(t.amount)]),
  );

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(107, 104, 137);
    doc.text(`Nexora · ${monthLabel(r.month)} · page ${i} of ${pages}`, W / 2, H - 20, { align: 'center' });
  }
  return doc.output('blob');
}
