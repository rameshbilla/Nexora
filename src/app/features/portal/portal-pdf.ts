import type { jsPDF } from 'jspdf';
import { METHOD_LABEL, PAY_MODE_LABEL } from '../../shared/domain/lending';
import { DUE_STATE_LABEL } from '../../shared/domain/rentals';
import { CHIT_PAY_LABEL, ChitPayMode, ChitView, DUE_LABEL, monthName } from '../../shared/domain/chit-group';
import { LoanStatement, PortalAgreement, PortalCustomer, PortalLoan, ReceiptKind, ReceiptStatus, RentStatement } from '../../shared/domain/portal';
import { InterestFrequency, InterestMethod, IsoDate, Paise, PayMode, RentPaymentMode } from '../../shared/models/domain';
import { pdfInr } from '../money/shared/finance-export';
import { modeLabel } from '../rentals/rental-labels';
import { fullDate, monthText, type PdfLang, rateText } from './portal-text';

interface Contact { name: string; phone: string; address: string; signature: string }
interface Party { name: string; code: string; mobile: string }

export interface RentSnapshot {
  owner: Contact;
  party: Party | null;
  property: { name: string; unit: string; address: string };
  payment: { amount: Paise; date: IsoDate; mode: RentPaymentMode; reference: string; remarks: string };
  periods: { from: IsoDate; to: IsoDate; rent: Paise; paid: Paise; left: Paise }[];
  rent: Paise;
  previous_pending: Paise;
  remaining: Paise;
  advance: Paise;
}

export interface LoanSnapshot {
  owner: Contact;
  party: Party;
  loan: { id: string; principal: Paise; rate_bps: number; method: InterestMethod; frequency: InterestFrequency; start_date: IsoDate };
  payment: { amount: Paise; date: IsoDate; mode: PayMode; reference: string; principal: Paise; interest: Paise; remarks: string };
  principal_after: Paise | null;
  interest_after: Paise | null;
}

export interface ChitSnapshot {
  owner: Contact;
  party: Party;
  group: { name: string; code: string; member_no: number; month_no: number; months: number; month: IsoDate; due_date: IsoDate };
  payment: { amount: Paise; date: IsoDate; mode: ChitPayMode; reference: string; remarks: string };
  installment: Paise;
  dividend: Paise;
  due: Paise;
  paid_before: Paise;
  remaining: Paise;
}

/** A receipt as the server issued it: a frozen copy of the facts, with its own number. */
export type IssuedReceipt = { id: string; payment_id: string; receipt_no: string; status: ReceiptStatus; issued_at: string } & (
  | { kind: 'rent'; snapshot: RentSnapshot }
  | { kind: 'loan'; snapshot: LoanSnapshot }
  | { kind: 'chit'; snapshot: ChitSnapshot }
);

export type { PdfLang } from './portal-text';

const NOTE = 'Balances are as they stood right after this payment. If the payment is later corrected or reversed, this receipt is cancelled in Nexora and a new number is issued.';
const ADVANCE_NOTE = 'Kept as an advance for the coming months.';

const TE: Record<string, string> = {
  'RENT RECEIPT': 'అద్దె రసీదు', 'LOAN PAYMENT RECEIPT': 'రుణ చెల్లింపు రసీదు', 'Receipt number': 'రసీదు సంఖ్య', 'Receipt date': 'రసీదు తేదీ',
  Owner: 'యజమాని', Lender: 'రుణదాత', Tenant: 'అద్దెదారు', Borrower: 'రుణగ్రహీత', Name: 'పేరు', Mobile: 'మొబైల్', Address: 'చిరునామా', 'Tenant ID': 'అద్దెదారు ఐడి', 'Borrower ID': 'రుణగ్రహీత ఐడి',
  Property: 'ఆస్తి', 'Unit / House number': 'యూనిట్ / ఇంటి సంఖ్య', Payment: 'చెల్లింపు', 'Payment date': 'చెల్లింపు తేదీ', 'Payment method': 'చెల్లింపు విధానం', 'Transaction reference': 'లావాదేవీ సూచిక',
  'Payment status': 'చెల్లింపు స్థితి', 'Paid in full': 'పూర్తిగా చెల్లించబడింది', 'Part payment': 'పాక్షిక చెల్లింపు', Received: 'అందింది', Remarks: 'గమనికలు', 'Rent month': 'అద్దె నెల', Rent: 'అద్దె', Paid: 'చెల్లించినది', Pending: 'బాకీ',
  'Rent amount': 'అద్దె మొత్తం', 'Previous pending balance': 'మునుపటి బాకీ', 'Amount paid': 'చెల్లించిన మొత్తం', 'Kept as advance': 'అడ్వాన్స్‌గా ఉంచినది', 'Remaining pending amount': 'మిగిలిన బాకీ',
  Loan: 'రుణం', 'Loan number': 'రుణ సంఖ్య', 'Original amount': 'అసలు మొత్తం', 'Interest rate': 'వడ్డీ రేటు', 'Given on': 'ఇచ్చిన తేదీ', 'Towards principal': 'అసలుకు', 'Towards interest': 'వడ్డీకి',
  'Principal outstanding': 'మిగిలిన అసలు', 'Interest pending': 'మిగిలిన వడ్డీ', 'Total remaining': 'మొత్తం బాకీ', Signature: 'సంతకం',
  Cash: 'నగదు', Bank: 'బ్యాంక్', 'Bank transfer': 'బ్యాంక్ బదిలీ', Cheque: 'చెక్', Card: 'కార్డ్', Other: 'ఇతర',
  [NOTE]: 'ఈ చెల్లింపు జరిగిన వెంటనే ఉన్న బాకీ వివరాలు ఇవి. తర్వాత ఈ చెల్లింపును సరిచేసినా లేదా రద్దు చేసినా, ఈ రసీదు Nexora లో రద్దవుతుంది, కొత్త సంఖ్య ఇవ్వబడుతుంది.',
  'CHIT INSTALMENT RECEIPT': 'చిట్ వాయిదా రసీదు', Foreman: 'ఫోర్‌మన్', Member: 'సభ్యుడు', 'Member ID': 'సభ్యుని ఐడి', 'Chit group': 'చిట్ గ్రూప్', 'Group code': 'గ్రూప్ కోడ్', 'Member number': 'సభ్యుని సంఖ్య', 'Chit month': 'చిట్ నెల',
  'Monthly instalment': 'నెలవారీ వాయిదా', 'Dividend adjusted': 'సర్దుబాటు చేసిన డివిడెండ్', 'Instalment due': 'చెల్లించవలసిన వాయిదా', 'Paid earlier': 'ఇంతకు ముందు చెల్లించినది',
  [ADVANCE_NOTE]: 'రాబోయే నెలలకు అడ్వాన్స్‌గా ఉంచబడింది.',
};

const BLUE: Rgb = [29, 78, 216];
const INK: Rgb = [15, 31, 67];
const GREY: Rgb = [86, 98, 127];
const LINE: Rgb = [214, 223, 240];
type Rgb = [number, number, number];

/** Text the built-in PDF font can show. Anything else (Telugu, Hindi…) is drawn by the browser. */
const LATIN = /^[\x20-\x7E\u00A0-\u00FF]*$/;
const plain = (s: string) => s.replace(/₹\s?/g, 'INR ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/•/g, '·').replace(/\s+/g, ' ').trim();

/**
 * A4 page writer. Latin text is real PDF text. Other scripts need letters joined and stacked,
 * which jsPDF cannot do, so the browser draws them and the result is placed as a sharp image.
 */
class Page {
  readonly W = 595.28;
  readonly H = 841.89;
  readonly M = 40;
  y = 40;
  constructor(readonly doc: jsPDF, private readonly lang: PdfLang) {}

  t(s: string): string {
    return this.lang === 'te' ? TE[s] ?? s : s;
  }

  private ctx(size: number, bold: boolean): CanvasRenderingContext2D | null {
    const c = document.createElement('canvas').getContext('2d');
    if (c) c.font = `${bold ? 700 : 400} ${size}px "Noto Sans Telugu", "Nirmala UI", Gautami, Inter, sans-serif`;
    return c;
  }

  width(s: string, size: number, bold = false): number {
    if (LATIN.test(s)) {
      this.doc.setFont('helvetica', bold ? 'bold' : 'normal');
      this.doc.setFontSize(size);
      return this.doc.getTextWidth(s);
    }
    return this.ctx(size, bold)?.measureText(s).width ?? s.length * size * 0.6;
  }

  text(raw: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: Rgb; align?: 'left' | 'right' | 'center' } = {}): void {
    const s = plain(raw);
    if (!s) return;
    const { size = 9.5, bold = false, color = INK, align = 'left' } = o;
    if (LATIN.test(s)) {
      this.doc.setFont('helvetica', bold ? 'bold' : 'normal');
      this.doc.setFontSize(size);
      this.doc.setTextColor(...color);
      this.doc.text(s, x, y, { align });
      return;
    }
    const k = 4;
    const w = Math.ceil(this.width(s, size, bold)) + 2;
    const h = Math.ceil(size * 1.9);
    const canvas = document.createElement('canvas');
    canvas.width = w * k;
    canvas.height = h * k;
    const c = canvas.getContext('2d');
    if (!c) return;
    c.font = this.ctx(size * k, bold)!.font;
    c.fillStyle = `rgb(${color.join(',')})`;
    c.textBaseline = 'alphabetic';
    c.fillText(s, k, size * 1.3 * k);
    this.doc.addImage(canvas.toDataURL('image/png'), 'PNG', align === 'right' ? x - w + 1 : align === 'center' ? x - w / 2 : x - 1, y - size * 1.3, w, h, undefined, 'FAST');
  }

  /** Splits at spaces to fit; a single longer word is cut with "...". */
  wrap(raw: string, max: number, size = 9.5, bold = false, lines = 3): string[] {
    const out: string[] = [];
    let cur = '';
    for (const w of plain(raw).split(' ')) {
      const next = cur ? `${cur} ${w}` : w;
      if (this.width(next, size, bold) <= max) cur = next;
      else {
        if (cur) out.push(cur);
        cur = w;
      }
    }
    if (cur) out.push(cur);
    return (out.length > lines ? [...out.slice(0, lines - 1), out.slice(lines - 1).join(' ')] : out).map((l) => {
      if (this.width(l, size, bold) <= max) return l;
      let cut = [...l];
      while (cut.length > 1 && this.width(cut.join('') + '...', size, bold) > max) cut = cut.slice(0, -1);
      return cut.join('') + '...';
    });
  }

  ensure(h: number): boolean {
    if (this.y + h <= this.H - 56) return false;
    this.doc.addPage();
    this.y = this.M;
    return true;
  }

  async header(title: string, right: [string, string][]): Promise<void> {
    const d = this.doc;
    d.setFillColor(...BLUE);
    d.rect(0, 0, this.W, 92, 'F');
    const mark = await logo();
    if (mark) d.addImage(mark, 'PNG', this.M, 26, 34, 34, undefined, 'FAST');
    this.text('Nexora', this.M + (mark ? 44 : 0), 49, { size: 17, bold: true, color: [255, 255, 255] });
    this.text(title, this.M, 80, { size: 11, bold: true, color: [214, 228, 255] });
    let y = 38;
    for (const [k, v] of right) {
      this.text(k, this.W - this.M, y, { size: 8, color: [214, 228, 255], align: 'right' });
      this.text(v, this.W - this.M, y + 13, { size: 11, bold: true, color: [255, 255, 255], align: 'right' });
      y += 28;
    }
    this.y = 116;
  }

  heading(s: string, x = this.M): void {
    this.text(s, x, this.y, { size: 10.5, bold: true, color: BLUE });
  }

  /** Label / value blocks side by side. */
  blocks(cols: { title: string; rows: [string, string][] }[]): void {
    const gap = 24;
    const w = (this.W - 2 * this.M - gap * (cols.length - 1)) / cols.length;
    const lines = cols.map((c) => c.rows.filter(([, v]) => v).map(([k, v]) => ({ k, v: this.wrap(v, w - 96) })));
    this.ensure(22 + Math.max(...lines.map((l) => l.reduce((s, r) => s + r.v.length * 14 + 3, 0))));
    const top = this.y;
    let end = top;
    cols.forEach((c, i) => {
      const x = this.M + i * (w + gap);
      this.y = top;
      this.heading(c.title, x);
      this.y += 18;
      for (const r of lines[i]) {
        this.text(r.k, x, this.y, { size: 8.5, color: GREY });
        r.v.forEach((line, j) => this.text(line, x + 96, this.y + j * 14, {}));
        this.y += r.v.length * 14 + 3;
      }
      end = Math.max(end, this.y);
    });
    this.y = end + 12;
  }

  table(cols: { label: string; w: number; right?: boolean }[], rows: string[][], empty = 'Nothing in this period.'): void {
    const usable = this.W - 2 * this.M;
    const xs = cols.map((c, i) => this.M + 8 + cols.slice(0, i).reduce((s, q) => s + q.w, 0) * (usable - 16) + (c.right ? c.w * (usable - 16) : 0));
    const head = () => {
      this.doc.setFillColor(237, 242, 251);
      this.doc.rect(this.M, this.y - 13, usable, 20, 'F');
      cols.forEach((c, i) => this.text(c.label, xs[i], this.y, { size: 8.5, bold: true, color: GREY, align: c.right ? 'right' : 'left' }));
      this.y += 21;
    };
    this.ensure(48);
    head();
    for (const r of rows) {
      if (this.ensure(20)) { this.y += 12; head(); }
      r.forEach((v, i) => this.text(this.wrap(v, cols[i].w * (usable - 16) - 6, 9, false, 1)[0] ?? '', xs[i], this.y, { size: 9, align: cols[i].right ? 'right' : 'left' }));
      this.doc.setDrawColor(...LINE);
      this.doc.setLineWidth(0.5);
      this.doc.line(this.M, this.y + 6, this.W - this.M, this.y + 6);
      this.y += 19;
    }
    if (!rows.length) { this.text(empty, this.M + 8, this.y, { size: 9, color: GREY }); this.y += 19; }
    this.y += 10;
  }

  /** Right-hand totals box; `strong` rows are larger. */
  totals(rows: { k: string; v: string; strong?: boolean }[]): void {
    const w = 290;
    const h = rows.reduce((s, r) => s + (r.strong ? 24 : 18), 14);
    this.ensure(h + 8);
    const x = this.W - this.M - w;
    this.doc.setDrawColor(...LINE);
    this.doc.setFillColor(247, 250, 255);
    this.doc.roundedRect(x, this.y - 4, w, h, 6, 6, 'FD');
    let y = this.y + 14;
    for (const r of rows) {
      this.text(r.k, x + 12, y, { size: r.strong ? 10.5 : 9, bold: r.strong, color: r.strong ? INK : GREY });
      this.text(r.v, x + w - 12, y, { size: r.strong ? 12.5 : 9.5, bold: true, color: r.strong ? BLUE : INK, align: 'right' });
      y += r.strong ? 24 : 18;
    }
    this.y += h + 18;
  }

  note(s: string): void {
    for (const l of this.wrap(s, this.W - 2 * this.M, 8.5, false, 4)) { this.ensure(12); this.text(l, this.M, this.y, { size: 8.5, color: GREY }); this.y += 12; }
  }

  signature(name: string): void {
    if (!name) return;
    this.ensure(76);
    this.y += 40;
    const x = this.W - this.M - 170;
    this.doc.setDrawColor(...GREY);
    this.doc.setLineWidth(0.7);
    this.doc.line(x, this.y, x + 170, this.y);
    this.text(name, x + 85, this.y + 14, { bold: true, align: 'center' });
    this.text(this.t('Signature'), x + 85, this.y + 27, { size: 8, color: GREY, align: 'center' });
    this.y += 40;
  }

  finish(label: string): Blob {
    const n = this.doc.getNumberOfPages();
    const stamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    for (let i = 1; i <= n; i++) {
      this.doc.setPage(i);
      this.doc.setDrawColor(...LINE);
      this.doc.setLineWidth(0.5);
      this.doc.line(this.M, this.H - 40, this.W - this.M, this.H - 40);
      this.text(`Generated by Nexora on ${stamp} IST`, this.M, this.H - 26, { size: 7.5, color: GREY });
      this.text(`${label} · page ${i} of ${n}`, this.W - this.M, this.H - 26, { size: 7.5, color: GREY, align: 'right' });
    }
    return this.doc.output('blob');
  }
}

let logoData: Promise<string | null> | null = null;
function logo(): Promise<string | null> {
  logoData ??= fetch('brand/nexora-mark.png')
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('logo'))))
    .then((b) => new Promise<string>((ok, bad) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => bad(f.error); f.readAsDataURL(b); }))
    .catch(() => { logoData = null; return null; }); // the receipt is complete without it
  return logoData;
}

async function page(lang: PdfLang): Promise<Page> {
  const { jsPDF } = await import('jspdf');
  return new Page(new jsPDF({ unit: 'pt', format: 'a4', compress: true }), lang);
}

const istDay = (iso: string): IsoDate => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export async function receiptPdf(r: IssuedReceipt, lang: PdfLang = 'en'): Promise<Blob> {
  if (r.status !== 'valid') throw new Error('This receipt is no longer valid.');
  const p = await page(lang);
  const t = (s: string) => p.t(s);
  const day = (d: IsoDate) => fullDate(d, lang);
  p.doc.setProperties({ title: `${r.receipt_no} · Nexora` });
  await p.header(t(r.kind === 'rent' ? 'RENT RECEIPT' : r.kind === 'chit' ? 'CHIT INSTALMENT RECEIPT' : 'LOAN PAYMENT RECEIPT'), [[t('Receipt number'), r.receipt_no], [t('Receipt date'), day(istDay(r.issued_at))]]);
  if (r.kind === 'rent') {
    const s = r.snapshot;
    p.blocks([
      { title: t('Owner'), rows: [[t('Name'), s.owner.name], [t('Mobile'), s.owner.phone], [t('Address'), s.owner.address]] },
      { title: t('Tenant'), rows: [[t('Name'), s.party?.name ?? '-'], [t('Tenant ID'), s.party?.code ?? ''], [t('Mobile'), s.party?.mobile ?? '']] },
    ]);
    p.blocks([
      { title: t('Property'), rows: [[t('Name'), s.property.name], [t('Unit / House number'), s.property.unit], [t('Address'), s.property.address]] },
      { title: t('Payment'), rows: [
        [t('Payment date'), day(s.payment.date)], [t('Payment method'), t(modeLabel(s.payment.mode))], [t('Transaction reference'), s.payment.reference || '-'],
        [t('Payment status'), t(s.remaining > 0 ? 'Part payment' : 'Paid in full')]] },
    ]);
    p.table([{ label: t('Rent month'), w: 0.4 }, { label: t('Rent'), w: 0.2, right: true }, { label: t('Paid'), w: 0.2, right: true }, { label: t('Pending'), w: 0.2, right: true }],
      s.periods.map((q) => [monthText(q.from, q.to, lang), pdfInr(q.rent), pdfInr(q.paid), pdfInr(q.left)]), t(ADVANCE_NOTE));
    p.totals([
      { k: t('Rent amount'), v: pdfInr(s.rent) },
      { k: t('Previous pending balance'), v: pdfInr(s.previous_pending) },
      { k: t('Amount paid'), v: pdfInr(s.payment.amount), strong: true },
      ...(s.advance > 0 ? [{ k: t('Kept as advance'), v: pdfInr(s.advance) }] : []),
      { k: t('Remaining pending amount'), v: pdfInr(s.remaining) },
    ]);
  } else if (r.kind === 'chit') {
    const s = r.snapshot;
    p.blocks([
      { title: t('Foreman'), rows: [[t('Name'), s.owner.name], [t('Mobile'), s.owner.phone], [t('Address'), s.owner.address]] },
      { title: t('Member'), rows: [[t('Name'), s.party.name], [t('Member ID'), s.party.code], [t('Mobile'), s.party.mobile]] },
    ]);
    p.blocks([
      { title: t('Chit group'), rows: [[t('Name'), s.group.name], [t('Group code'), s.group.code], [t('Member number'), String(s.group.member_no)], [t('Chit month'), `${monthName(s.group.month)} (${s.group.month_no}/${s.group.months})`]] },
      { title: t('Payment'), rows: [[t('Payment date'), day(s.payment.date)], [t('Payment method'), t(CHIT_PAY_LABEL[s.payment.mode])], [t('Transaction reference'), s.payment.reference || '-'], [t('Payment status'), t(s.remaining > 0 ? 'Part payment' : 'Paid in full')]] },
    ]);
    p.totals([
      { k: t('Monthly instalment'), v: pdfInr(s.installment) },
      ...(s.dividend > 0 ? [{ k: t('Dividend adjusted'), v: pdfInr(s.dividend) }] : []),
      { k: t('Instalment due'), v: pdfInr(s.due) },
      ...(s.paid_before > 0 ? [{ k: t('Paid earlier'), v: pdfInr(s.paid_before) }] : []),
      { k: t('Amount paid'), v: pdfInr(s.payment.amount), strong: true },
      { k: t('Remaining pending amount'), v: pdfInr(s.remaining) },
    ]);
  } else {
    const s = r.snapshot;
    p.blocks([
      { title: t('Lender'), rows: [[t('Name'), s.owner.name], [t('Mobile'), s.owner.phone], [t('Address'), s.owner.address]] },
      { title: t('Borrower'), rows: [[t('Name'), s.party.name], [t('Borrower ID'), s.party.code], [t('Mobile'), s.party.mobile]] },
    ]);
    p.blocks([
      { title: t('Loan'), rows: [[t('Loan number'), s.loan.id], [t('Original amount'), pdfInr(s.loan.principal)], [t('Interest rate'), `${rateText(s.loan)}, ${METHOD_LABEL[s.loan.method].toLowerCase()}`], [t('Given on'), day(s.loan.start_date)]] },
      { title: t('Payment'), rows: [[t('Payment date'), day(s.payment.date)], [t('Payment method'), t(PAY_MODE_LABEL[s.payment.mode])], [t('Transaction reference'), s.payment.reference || '-'], [t('Payment status'), t('Received')]] },
    ]);
    const known = s.principal_after !== null && s.interest_after !== null;
    p.totals([
      { k: t('Towards principal'), v: pdfInr(s.payment.principal) },
      { k: t('Towards interest'), v: pdfInr(s.payment.interest) },
      { k: t('Amount paid'), v: pdfInr(s.payment.amount), strong: true },
      ...(s.principal_after !== null ? [{ k: t('Principal outstanding'), v: pdfInr(s.principal_after) }] : []),
      ...(s.interest_after !== null ? [{ k: t('Interest pending'), v: pdfInr(s.interest_after) }] : []),
      ...(known ? [{ k: t('Total remaining'), v: pdfInr(s.principal_after! + s.interest_after!) }] : []),
    ]);
  }
  if (r.snapshot.payment.remarks) p.note(`${t('Remarks')}: ${r.snapshot.payment.remarks}`);
  p.note(t(NOTE));
  p.signature(r.snapshot.owner.signature);
  return p.finish(r.receipt_no);
}

export async function rentStatementPdf(c: PortalCustomer, ag: PortalAgreement, s: RentStatement): Promise<Blob> {
  const p = await page('en');
  await p.header('RENT STATEMENT', [['Period', `${fullDate(s.from)} - ${fullDate(s.to)}`], ['Tenant ID', c.code]]);
  p.blocks([
    { title: 'Tenant', rows: [['Name', c.name], ['Mobile', c.mobile]] },
    { title: 'Property', rows: [['Name', `${ag.property.name}, ${ag.unit.code}`], ['Address', ag.property.address], ['Owner', c.owner.name]] },
  ]);
  p.heading('Monthly rent');
  p.y += 22;
  p.table([{ label: 'Month', w: 0.28 }, { label: 'Due date', w: 0.16 }, { label: 'Rent', w: 0.16, right: true }, { label: 'Paid', w: 0.16, right: true }, { label: 'Pending', w: 0.14, right: true }, { label: 'Status', w: 0.1, right: true }],
    s.months.map((m) => [monthText(m.due.period_start, m.due.period_end, 'en'), fullDate(m.due.due_date), pdfInr(m.total), pdfInr(m.paid), pdfInr(m.outstanding), DUE_STATE_LABEL[m.state]]));
  p.ensure(60);
  p.heading('Payments received');
  p.y += 22;
  p.table([{ label: 'Date', w: 0.2 }, { label: 'Method', w: 0.2 }, { label: 'Reference', w: 0.38 }, { label: 'Amount', w: 0.22, right: true }],
    s.payments.map((q) => [fullDate(q.payment_date), modeLabel(q.payment_mode), q.txn_reference || '-', pdfInr(q.amount)]));
  p.totals([
    { k: s.opening < 0 ? 'Opening advance' : 'Opening balance', v: pdfInr(Math.abs(s.opening)) },
    { k: 'Rent in this period', v: pdfInr(s.charged) },
    { k: 'Payments received', v: pdfInr(s.paid) },
    ...(s.others > 0 ? [{ k: 'Paid by others on this agreement', v: pdfInr(s.others) }] : []),
    { k: 'Overdue', v: pdfInr(s.overdue) },
    { k: s.closing < 0 ? 'Closing advance' : 'Closing balance', v: pdfInr(Math.abs(s.closing)), strong: true },
  ]);
  p.note('Closing balance = opening balance + rent - payments. "Paid" and "Pending" of each month include later payments. Payments waiting for the owner to verify are not included.');
  return p.finish('Rent statement');
}

export async function loanStatementPdf(c: PortalCustomer, loan: PortalLoan, s: LoanStatement): Promise<Blob> {
  const p = await page('en');
  const r = loan.record;
  await p.header('LOAN STATEMENT', [['Period', `${fullDate(s.from)} - ${fullDate(s.to)}`], ['Borrower ID', c.code]]);
  p.blocks([
    { title: 'Borrower', rows: [['Name', c.name], ['Mobile', c.mobile], ['Lender', c.owner.name]] },
    { title: 'Loan', rows: [['Loan number', r.id.slice(0, 8).toUpperCase()], ['Original amount', pdfInr(s.original)], ['Interest', `${rateText(r)}, ${METHOD_LABEL[r.method].toLowerCase()}`], ['Given on', fullDate(r.start_date)]] },
  ]);
  p.heading('Payments');
  p.y += 22;
  p.table([{ label: 'Date', w: 0.18 }, { label: 'Entry', w: 0.2 }, { label: 'Principal', w: 0.2, right: true }, { label: 'Interest', w: 0.2, right: true }, { label: 'Principal left', w: 0.22, right: true }],
    s.rows.map((q) => [fullDate(q.date), q.kind === 'disbursement' ? 'Amount given' : 'Repayment', pdfInr(q.principal), pdfInr(q.interest), pdfInr(q.principalAfter)]));
  p.totals([
    { k: 'Opening principal', v: pdfInr(s.openingPrincipal) },
    { k: 'Opening interest pending', v: pdfInr(s.openingInterest) },
    ...(s.given > 0 ? [{ k: 'Amount given', v: pdfInr(s.given) }] : []),
    { k: 'Principal repaid', v: pdfInr(s.principalRepaid) },
    { k: 'Interest charged', v: pdfInr(s.interestCharged) },
    { k: 'Interest paid', v: pdfInr(s.interestPaid) },
    { k: 'Outstanding principal', v: pdfInr(s.principal) },
    { k: 'Pending interest', v: pdfInr(s.interestPending) },
    { k: 'Closing balance', v: pdfInr(s.closing), strong: true },
  ]);
  p.note(`Interest is worked out day by day up to ${fullDate(s.to)}.`);
  return p.finish('Loan statement');
}

/** A member's own account in one chit group: instalments and payments. */
export async function chitStatementPdf(v: ChitView, owner: string): Promise<Blob> {
  const p = await page('en');
  const { group: g, member: m } = v.chit;
  await p.header('CHIT STATEMENT', [['Group', g.code], ['Member ID', m.member_code]]);
  p.blocks([
    { title: 'Member', rows: [['Name', m.full_name], ['Number', String(m.member_no)], ['Joined', fullDate(m.joined_on)]] },
    { title: 'Chit group', rows: [['Name', g.name], ['Chit value', pdfInr(g.chit_value)], ['Instalment', pdfInr(g.installment)], ['Period', `${fullDate(g.start_date)} - ${fullDate(g.end_date)}`], ['Foreman', g.foreman_name || owner]] },
  ]);
  p.heading('Instalments');
  p.y += 22;
  p.table([{ label: 'Month', w: 0.16 }, { label: 'Due date', w: 0.18 }, { label: 'Dividend', w: 0.15, right: true }, { label: 'Due', w: 0.17, right: true }, { label: 'Paid', w: 0.17, right: true }, { label: 'Status', w: 0.17, right: true }],
    v.months.map((x) => [monthName(x.c.month), fullDate(x.c.due_date), pdfInr(x.c.dividend), pdfInr(x.c.due), pdfInr(x.c.paid), DUE_LABEL[x.state].label]));
  p.ensure(60);
  p.heading('Payments received');
  p.y += 22;
  p.table([{ label: 'Date', w: 0.2 }, { label: 'For month', w: 0.18 }, { label: 'Method', w: 0.18 }, { label: 'Reference', w: 0.24 }, { label: 'Amount', w: 0.2, right: true }],
    v.chit.payments.filter((q) => q.status === 'active').map((q) => [fullDate(q.paid_on), monthName(v.chit.cycles.find((c) => c.id === q.cycle_id)!.month), CHIT_PAY_LABEL[q.method], q.reference || '-', pdfInr(q.amount)]));
  p.totals([
    { k: 'Total paid', v: pdfInr(v.totalPaid), strong: true },
    { k: 'Pending now', v: pdfInr(v.pending) },
    { k: 'of which overdue', v: pdfInr(v.overdue) },
    { k: 'Left until the end', v: pdfInr(v.remaining) },
  ]);
  p.note('"Left until the end" is before dividends of months still to come.');
  return p.finish('Chit statement');
}
