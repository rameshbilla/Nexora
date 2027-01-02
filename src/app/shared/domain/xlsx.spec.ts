import { columnName, xlsxBytes } from './xlsx';

describe('xlsx writer', () => {
  it('names columns like Excel', () => {
    expect([0, 25, 26, 51, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AZ', 'ZZ', 'AAA']);
  });
  it('writes text safely, money in rupees, and unique valid sheet names', () => {
    const text = new TextDecoder().decode(xlsxBytes([{ name: 'A/B', rows: [['Bill', 'Amount'], ['R&D <x> \u0001=1+1', { money: 123456 }]] }, { name: 'A B', rows: [['n'], [3]] }]));
    expect(text.startsWith('PK')).toBe(true);
    expect(text).toContain('R&amp;D &lt;x&gt; =1+1</t>');
    expect(text).toContain('<v>1234.56</v>');
    expect(text).toContain('name="A B"');
    expect(text).toContain('name="A B 2"');
  });
});
