import { parseCount, parseFloor, UnitInput, unitErrors } from './unit-input';

const ok: UnitInput = { propertyId: 'p', code: 'F3', floor: '', area: '', beds: '', baths: '', rent: '', deposit: '' };

describe('unit form checks', () => {
  it('lets a property have many units with different codes', () => {
    expect(unitErrors(ok, ['F1', 'F2'])).toEqual({});
    expect(unitErrors({ ...ok, floor: 'Ground', area: '1,200', beds: '2', baths: '1', rent: '12,000', deposit: '₹24000' }, ['F1'])).toEqual({});
  });

  it('names the field that is wrong', () => {
    expect(unitErrors({ ...ok, code: ' f2 ' }, ['F1', 'F2']).code).toContain('already has a unit "f2"');
    expect(Object.keys(unitErrors({ propertyId: '', code: ' ', floor: 'top', area: '1200.5', beds: '-1', baths: '51', rent: 'abc', deposit: '1.234' }, [])).sort())
      .toEqual(['area', 'baths', 'beds', 'code', 'deposit', 'floor', 'propertyId', 'rent']);
    expect(unitErrors({ ...ok, floor: '201' }, []).floor).toBeTruthy();
  });

  it('reads floors and counts as people write them', () => {
    expect(['', 'G', 'ground floor', '1st', '2nd floor', '-1', '3', '1.5'].map(parseFloor)).toEqual([null, 0, 0, 1, 2, -1, 3, undefined]);
    expect(['', '1,200', '1 200', '12x'].map(parseCount)).toEqual([null, 1200, 1200, undefined]);
  });
});
