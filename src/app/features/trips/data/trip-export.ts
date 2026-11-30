import { inject, Injectable } from '@angular/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNative } from '../../../core/native/platform';
import { isExpenseFullyPaid } from '../../../shared/domain/trip/balances';
import { byCategory } from '../../../shared/domain/trip/reports';
import { currencyDecimals } from '../../../shared/domain/trip/money';
import { TripStore } from '../state/trip.store';
import { category, dateRange, methodLabel, SETTLEMENT_LABEL } from '../ui/format';

/**
 * Trip report exports. Everything is generated on the phone from the loaded records:
 * CSV (expenses, settlements), a PDF summary, and a plain-text summary to share.
 */
@Injectable({ providedIn: 'root' })
export class TripExportService {
  private readonly s = inject(TripStore);

  /** Plain number for files ("1234.50"), no currency symbol, so spreadsheets can sum it. */
  private num(minor: number, cur = this.s.currency()): string {
    const d = currencyDecimals(cur);
    return (minor / 10 ** d).toFixed(d);
  }

  /** "INR 1,234.50": the standard PDF fonts have no ₹ glyph, so PDFs use the code. */
  private pdfMoney(minor: number): string {
    const cur = this.s.currency();
    const d = currencyDecimals(cur);
    return `${cur} ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }).format(minor / 10 ** d)}`;
  }

  private slug(): string {
    return (this.s.trip()?.name ?? 'trip').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trip';
  }

  expensesCsv(): string {
    const rows: string[][] = [
      ['Date', 'Title', 'Category', 'Currency', 'Amount', 'Exchange rate', `Amount (${this.s.currency()})`, 'Paid by', 'Payment status', 'Paid at', 'Method', 'Split method', 'Shares', 'Location', 'Reference', 'Notes'],
    ];
    for (const e of [...this.s.liveExpenses()].sort((a, b) => a.spent_at.localeCompare(b.spent_at))) {
      rows.push([
        e.spent_at,
        e.title,
        category(e.category).label,
        e.currency,
        this.num(e.amount, e.currency),
        e.fx_rate,
        this.num(e.amount_base),
        e.payers.map((p) => `${this.s.member(p.member_id)?.display_name ?? 'Former member'}: ${this.num(p.amount_base)}`).join('; '),
        isExpenseFullyPaid(e) ? 'Paid' : 'Not paid',
        e.payers.map((p) => p.paid_at ?? '').join('; '),
        [...new Set(e.payers.map((p) => methodLabel(p.method)))].join('; '),
        e.split_method,
        e.splits.map((x) => `${this.s.member(x.member_id)?.display_name ?? 'Former member'}: ${this.num(x.share_base)}`).join('; '),
        e.location ?? '',
        e.reference ?? '',
        e.notes,
      ]);
    }
    return toCsv(rows);
  }

  settlementsCsv(): string {
    const rows: string[][] = [['Paid at', 'From', 'To', 'Currency', 'Amount', `Amount (${this.s.currency()})`, 'Method', 'Reference', 'Status', 'Note']];
    for (const x of [...this.s.settlements()].sort((a, b) => a.paid_at.localeCompare(b.paid_at))) {
      rows.push([x.paid_at, this.s.member(x.from_member_id)?.display_name ?? '', this.s.member(x.to_member_id)?.display_name ?? '', x.currency, this.num(x.amount, x.currency), this.num(x.amount_base), methodLabel(x.method), x.reference ?? '', SETTLEMENT_LABEL[x.status], x.note]);
    }
    return toCsv(rows);
  }

  summaryText(): string {
    const t = this.s.trip();
    if (!t) return '';
    const lines = [
      `${t.name}${t.destination ? ` (${t.destination})` : ''}, ${dateRange(t.start_date, t.end_date)}`,
      `Total spent: ${this.s.money(this.s.totalSpent())} across ${this.s.liveExpenses().length} expenses`,
      '',
      'Balances:',
      ...this.s.sheet().members
        .filter((b) => this.s.member(b.memberId)?.status !== 'removed' || b.net !== 0)
        .map((b) => `• ${this.s.member(b.memberId)?.display_name ?? 'Former member'}: paid ${this.s.money(b.paid)}, share ${this.s.money(b.share)}, ${b.net > 0 ? `gets back ${this.s.money(b.net)}` : b.net < 0 ? `owes ${this.s.money(-b.net)}` : 'settled'}`),
    ];
    const sug = this.s.suggestions();
    lines.push('', sug.length ? 'To settle up:' : 'Everyone is settled.');
    for (const x of sug) lines.push(`• ${this.s.member(x.from)?.display_name} pays ${this.s.member(x.to)?.display_name} ${this.s.money(x.amount)}`);
    lines.push('', 'Shared from Nexora');
    return lines.join('\n');
  }

  async pdf(): Promise<Blob> {
    const { jsPDF } = await import('jspdf');
    const t = this.s.trip()!;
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
      for (const r of rows) {
        ensure(16);
        cols.forEach((c, i) => {
          const v = c.w ? (doc.splitTextToSize(r[i] ?? '', c.w)[0] as string) : (r[i] ?? '');
          text(v, c.x, 9, false, c.align);
        });
        y += 14;
      }
    };

    doc.setTextColor(23, 21, 58);
    text(t.name, M, 20, true);
    y += 18;
    text(`${t.destination ? t.destination + ' · ' : ''}${dateRange(t.start_date, t.end_date)} · ${this.s.activeMembers().length} people · currency ${t.base_currency}`, M, 10);
    y += 14;
    text(`Generated ${new Date().toLocaleString('en-IN')}`, M, 8);
    y += 10;

    heading('Summary');
    const sheet = this.s.sheet();
    table(
      [{ label: 'Total spent', x: M }, { label: 'Counted (paid)', x: M + 170 }, { label: 'Not yet paid', x: M + 340 }],
      [[this.pdfMoney(this.s.totalSpent()), this.pdfMoney(sheet.totalCounted), this.pdfMoney(sheet.totalUnpaid)]],
    );

    heading('Per person');
    table(
      [
        { label: 'Member', x: M, w: 150 },
        { label: 'Paid', x: M + 260, align: 'right' },
        { label: 'Share', x: M + 350, align: 'right' },
        { label: 'Settled', x: M + 440, align: 'right' },
        { label: 'Balance', x: W - M, align: 'right' },
      ],
      sheet.members.map((b) => [
        (this.s.member(b.memberId)?.display_name ?? 'Former member') + (this.s.member(b.memberId)?.status === 'removed' ? ' (removed)' : ''),
        this.pdfMoney(b.paid),
        this.pdfMoney(b.share),
        this.pdfMoney(b.settledOut - b.settledIn),
        (b.net > 0 ? '+' : '') + this.pdfMoney(b.net),
      ]),
    );
    y += 4;
    text('Balance = paid - share + reimbursements paid - reimbursements received. Positive means the member gets money back.', M, 8);
    y += 8;

    heading('Suggested payments to settle up');
    const sug = this.s.suggestions();
    if (sug.length) table([{ label: 'From', x: M, w: 180 }, { label: 'To', x: M + 200, w: 180 }, { label: 'Amount', x: W - M, align: 'right' }], sug.map((x) => [this.s.member(x.from)?.display_name ?? '', this.s.member(x.to)?.display_name ?? '', this.pdfMoney(x.amount)]));
    else {
      text('Everyone is settled.', M, 10);
      y += 14;
    }

    heading('By category');
    table([{ label: 'Category', x: M, w: 300 }, { label: 'Expenses', x: M + 360, align: 'right' }, { label: 'Amount', x: W - M, align: 'right' }], byCategory(this.s.liveExpenses()).map((c) => [category(c.key).label, String(c.count), this.pdfMoney(c.amount)]));

    heading('Expenses');
    table(
      [
        { label: 'Date', x: M },
        { label: 'Title', x: M + 62, w: 170 },
        { label: 'Paid by', x: M + 240, w: 110 },
        { label: 'Status', x: M + 360 },
        { label: 'Amount', x: W - M, align: 'right' },
      ],
      [...this.s.liveExpenses()]
        .sort((a, b) => a.spent_at.localeCompare(b.spent_at))
        .map((e) => [
          new Date(e.spent_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
          e.title,
          e.payers.map((p) => this.s.member(p.member_id)?.display_name ?? '').join(', '),
          isExpenseFullyPaid(e) ? 'Paid' : 'Not paid',
          this.pdfMoney(e.amount_base),
        ]),
    );

    if (this.s.settlements().length) {
      heading('Settlements');
      table(
        [{ label: 'Date', x: M }, { label: 'From -> To', x: M + 62, w: 220 }, { label: 'Status', x: M + 300 }, { label: 'Amount', x: W - M, align: 'right' }],
        this.s.settlements().map((x) => [
          new Date(x.paid_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
          `${this.s.member(x.from_member_id)?.display_name ?? ''} -> ${this.s.member(x.to_member_id)?.display_name ?? ''}`,
          SETTLEMENT_LABEL[x.status],
          this.pdfMoney(x.amount_base),
        ]),
      );
    }

    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(107, 104, 137);
      doc.text(`Nexora · ${t.name} · page ${i} of ${pages}`, W / 2, H - 20, { align: 'center' });
    }
    return doc.output('blob');
  }

  async saveCsv(kind: 'expenses' | 'settlements'): Promise<void> {
    const csv = kind === 'expenses' ? this.expensesCsv() : this.settlementsCsv();
    // BOM so Excel opens UTF-8 (₹, names) correctly.
    await this.deliver(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), `${this.slug()}-${kind}.csv`, 'text/csv');
  }

  async savePdf(): Promise<void> {
    await this.deliver(await this.pdf(), `${this.slug()}-report.pdf`, 'application/pdf');
  }

  async shareSummary(): Promise<'shared' | 'copied'> {
    const text = this.summaryText();
    if (isNative()) {
      await Share.share({ title: this.s.trip()?.name, text, dialogTitle: 'Share trip summary' });
      return 'shared';
    }
    if (navigator.share) {
      await navigator.share({ title: this.s.trip()?.name, text });
      return 'shared';
    }
    await navigator.clipboard.writeText(text);
    return 'copied';
  }

  /** Native: write to the cache folder and open the share sheet. Web: download. */
  private async deliver(blob: Blob, fileName: string, mime: string): Promise<void> {
    if (isNative()) {
      const data = await blobToBase64(blob);
      const res = await Filesystem.writeFile({ path: `exports/${fileName}`, data, directory: Directory.Cache, recursive: true });
      await Share.share({ title: fileName, files: [res.uri], dialogTitle: 'Save or share' });
      return;
    }
    const url = URL.createObjectURL(new Blob([blob], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

/** Quotes a CSV cell and neutralises spreadsheet formulas (=, +, -, @ at the start). */
export function csvCell(v: string): string {
  let s = v ?? '';
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
