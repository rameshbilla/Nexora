/**
 * A small Excel (.xlsx) writer: sheets of text, numbers and money, with a bold header row. The
 * file is an ordinary uncompressed ZIP, so no library is needed.
 */
export type XlsxCell = string | number | { money: number } | null;

export interface XlsxSheet {
  name: string;
  /** First row is the header. Money is in paise and written as rupees. */
  rows: readonly (readonly XlsxCell[])[];
}

const esc = (s: string) =>
  s
    // Characters XML cannot hold would make Excel refuse the file.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function columnName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Excel allows 31 characters, without \ / ? * [ ] :, and every name once. */
function sheetNames(sheets: readonly XlsxSheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s, i) => {
    const base = s.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || `Sheet${i + 1}`;
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base} ${k}`;
    used.add(name.toLowerCase());
    return name;
  });
}

function sheetXml(s: XlsxSheet): string {
  const cols = Math.max(1, ...s.rows.map((r) => r.length));
  const width = (c: number) => Math.min(44, Math.max(10, ...s.rows.slice(0, 500).map((r) => { const v = r[c]; return v && typeof v === 'object' ? 14 : String(v ?? '').length + 2; })));
  const row = (r: readonly XlsxCell[], i: number) =>
    `<row r="${i + 1}">${r
      .map((v, c) => {
        const ref = `${columnName(c)}${i + 1}`;
        if (v === null || v === '') return '';
        if (typeof v === 'object') return `<c r="${ref}" s="2"><v>${(v.money / 100).toFixed(2)}</v></c>`;
        if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
        return `<c r="${ref}" t="inlineStr"${i === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
      })
      .join('')}</row>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${Array.from({ length: cols }, (_, c) => `<col min="${c + 1}" max="${c + 1}" width="${width(c)}" customWidth="1"/>`).join('')}</cols><sheetData>${s.rows.map(row).join('')}</sheetData></worksheet>`;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: readonly [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const dir: Uint8Array[] = [];
  let at = 0;
  const head = (size: number, fill: (v: DataView) => void) => {
    const u = new Uint8Array(size);
    fill(new DataView(u.buffer));
    return u;
  };
  for (const [name, text] of files) {
    const n = enc.encode(name);
    const data = enc.encode(text);
    // Version, flags, method (stored), time, date (1 Jan 2020), crc, sizes, name length, extra length.
    const common = (v: DataView, o: number) => {
      v.setUint16(o, 20, true);
      v.setUint16(o + 8, 0x5021, true);
      v.setUint32(o + 10, crc32(data), true);
      v.setUint32(o + 14, data.length, true);
      v.setUint32(o + 18, data.length, true);
      v.setUint16(o + 22, n.length, true);
    };
    parts.push(head(30, (v) => (v.setUint32(0, 0x04034b50, true), common(v, 4))), n, data);
    dir.push(head(46, (v) => (v.setUint32(0, 0x02014b50, true), v.setUint16(4, 20, true), common(v, 6), v.setUint32(42, at, true))), n);
    at += 30 + n.length + data.length;
  }
  const dirSize = dir.reduce((s, d) => s + d.length, 0);
  const end = head(22, (v) => (v.setUint32(0, 0x06054b50, true), v.setUint16(8, files.length, true), v.setUint16(10, files.length, true), v.setUint32(12, dirSize, true), v.setUint32(16, at, true)));
  const out = new Uint8Array(at + dirSize + 22);
  let o = 0;
  for (const p of [...parts, ...dir, end]) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function xlsxBytes(sheets: readonly XlsxSheet[]): Uint8Array<ArrayBuffer> {
  const names = sheetNames(sheets);
  const x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const pkg = 'http://schemas.openxmlformats.org/package/2006';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${x}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${ct}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${x}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${x}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${x}<Relationships xmlns="${pkg}/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${x}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)] as [string, string]),
  ]);
}
