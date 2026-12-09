import { longDate } from '../../shared/domain/dates';
import { leftLabel, STATUS_LABEL, WARRANTY_CATEGORIES, WarrantySummary, WarrantyView } from '../../shared/domain/warranty';

/** "INR 1,234": the standard PDF fonts have no ₹ glyph. */
function pdfMoney(p: number | null): string {
  return p === null ? '-' : `INR ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(p / 100)}`;
}

/** A4 PDF: totals, then every product with its status and end date (ending soonest first). */
export async function warrantyReportPdf(views: readonly WarrantyView[], s: WarrantySummary, today = new Date()): Promise<Blob> {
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

  doc.setFont('helvetica', 'bold').setFontSize(18).text('Nexora warranty report', M, y);
  y += 18;
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(110).text(`As of ${today.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}`, M, y);
  doc.setTextColor(0);
  y += 26;

  const stats: Array<[string, string]> = [
    ['Products', String(s.total)],
    ['Active', String(s.active)],
    ['Expiring soon', String(s.expiring)],
    ['Expired', String(s.expired)],
    ['Documents', String(s.documents)],
    ['Value covered', pdfMoney(s.coveredValue)],
  ];
  const colW = (W - 2 * M) / 3;
  stats.forEach(([k, v], i) => {
    const x = M + (i % 3) * colW;
    const yy = y + Math.floor(i / 3) * 40;
    doc.setFontSize(9).setTextColor(110).text(k, x, yy);
    doc.setFontSize(14).setTextColor(0).setFont('helvetica', 'bold').text(v, x, yy + 16);
    doc.setFont('helvetica', 'normal');
  });
  y += 90;

  const cols = [
    { label: 'Product', x: M },
    { label: 'Category', x: M + 190 },
    { label: 'Cover ends', x: M + 300 },
    { label: 'Status', x: M + 390 },
    { label: 'Price', x: W - M, right: true },
  ];
  const head = () => {
    doc.setFontSize(9).setTextColor(110);
    for (const c of cols) doc.text(c.label, c.x, y, c.right ? { align: 'right' } : undefined);
    doc.setDrawColor(220).line(M, y + 5, W - M, y + 5);
    doc.setTextColor(0);
    y += 18;
  };
  head();
  const sorted = [...views].sort((a, b) => (a.end ?? '9999').localeCompare(b.end ?? '9999'));
  for (const v of sorted) {
    ensure(30);
    if (y === M) head();
    const p = v.product;
    doc.setFontSize(10).text(doc.splitTextToSize(p.name, 180)[0] as string, M, y);
    doc.setFontSize(8).setTextColor(110).text([p.brand, p.model_number].filter(Boolean).join(' · ').slice(0, 45), M, y + 10);
    doc.setTextColor(0).setFontSize(9);
    doc.text(WARRANTY_CATEGORIES[p.category]?.label ?? '', M + 190, y);
    doc.text(v.end ? longDate(v.end) : '-', M + 300, y);
    doc.text(STATUS_LABEL[v.status], M + 390, y);
    doc.setFontSize(8).setTextColor(110).text(v.end ? leftLabel(v.end, today) : '', M + 390, y + 10);
    doc.setTextColor(0).setFontSize(9).text(pdfMoney(p.purchase_price), W - M, y, { align: 'right' });
    y += 26;
  }
  if (!views.length) doc.setFontSize(10).text('No products added yet.', M, y);
  return doc.output('blob');
}
