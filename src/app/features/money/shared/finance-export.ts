import { csvBlob, deliverFile } from '../../../core/native/file-export';

/**
 * PDF and spreadsheet (CSV, opens in Excel) exports for the finance screens. Amounts in PDFs
 * use "INR" because the standard PDF fonts have no ₹ sign; CSV amounts are plain numbers so
 * they add up in Excel.
 */

export function pdfInr(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  return `${sign}INR ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: Math.abs(paise) % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(Math.abs(paise) / 100)}`;
}

export function csvAmount(paise: number): string {
  return (paise / 100).toFixed(2);
}

export interface PdfColumn {
  label: string;
  /** Share of the usable width (all columns add up to 1). */
  width: number;
  align?: 'left' | 'right';
}

export interface PdfSection {
  title: string;
  /** Label / value pairs shown as a summary grid. */
  pairs?: [string, string][];
  columns?: PdfColumn[];
  rows?: string[][];
  lines?: string[];
}

export async function financePdf(title: string, subtitle: string, sections: readonly PdfSection[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  const usable = W - 2 * M;
  let y = M;
  const clean = (s: string) => s.replace(/₹/g, 'INR ').replace(/[^\x20-\x7E]/g, (c) => (c === '–' || c === '—' ? '-' : c === '·' ? '-' : c === '…' ? '...' : c === '’' ? "'" : ''));
  const ensure = (h: number) => {
    if (y + h > H - M) {
      doc.addPage();
      y = M;
    }
  };
  const write = (s: string, x: number, size = 9, bold = false, align: 'left' | 'right' = 'left') => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.text(clean(s), x, y, { align });
  };

  doc.setTextColor(23, 21, 58);
  write(title, M, 18, true);
  y += 16;
  write(`${subtitle} - generated ${new Date().toLocaleString('en-IN')} by Nexora`, M, 8);
  y += 10;

  for (const s of sections) {
    ensure(40);
    y += 16;
    write(s.title, M, 12, true);
    y += 6;
    doc.setDrawColor(91, 63, 228);
    doc.setLineWidth(1);
    doc.line(M, y, W - M, y);
    y += 14;
    if (s.pairs?.length) {
      const per = 3;
      for (let i = 0; i < s.pairs.length; i += per) {
        ensure(30);
        s.pairs.slice(i, i + per).forEach(([k], j) => write(k, M + (usable / per) * j, 8));
        y += 12;
        s.pairs.slice(i, i + per).forEach(([, v], j) => write(v, M + (usable / per) * j, 10, true));
        y += 16;
      }
    }
    for (const line of s.lines ?? []) {
      for (const part of doc.splitTextToSize(clean(line), usable) as string[]) {
        ensure(14);
        write(part, M, 9);
        y += 13;
      }
    }
    if (s.columns?.length) {
      const xs: number[] = [];
      let x = M;
      for (const c of s.columns) {
        xs.push(c.align === 'right' ? x + c.width * usable - 4 : x);
        x += c.width * usable;
      }
      const header = () => {
        s.columns!.forEach((c, i) => write(c.label, xs[i], 8, true, c.align));
        y += 12;
      };
      ensure(24);
      header();
      for (const row of s.rows ?? []) {
        if (y + 13 > H - M) {
          doc.addPage();
          y = M;
          header();
        }
        s.columns.forEach((c, i) => {
          const max = c.width * usable - 6;
          const text = (doc.splitTextToSize(clean(row[i] ?? ''), max) as string[])[0] ?? '';
          write(text, xs[i], 8.5, false, c.align);
        });
        y += 13;
      }
      if (!s.rows?.length) {
        write('Nothing to show.', M, 9);
        y += 13;
      }
    }
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(107, 104, 137);
    doc.text(`Nexora - ${clean(title)} - page ${i} of ${pages}`, W / 2, H - 20, { align: 'center' });
  }
  return doc.output('blob');
}

/** Saves (web) or opens the share sheet (phone) for an export. */
export async function saveExport(kind: 'pdf' | 'csv', name: string, data: Blob | string[][]): Promise<void> {
  const safe = name.replace(/[\\/:*?"<>|]/g, '_');
  if (kind === 'pdf') await deliverFile(data as Blob, `${safe}.pdf`, 'application/pdf');
  else await deliverFile(csvBlob(data as string[][]), `${safe}.csv`, 'text/csv');
}
