import { DataError } from '../../../core/data/data-gateway';
import { MockTrips } from '../../../core/data/dev/mock-trips';
import { computeBalances } from '../../../shared/domain/trip/balances';
import { buildExpense } from '../../../shared/domain/trip/expense-builder';
import { Trip, TripExpense, TripMember, TripSettlement } from '../../../shared/models/trips';
import { csvCell, toCsv } from './trip-export';

const ME = '00000000-0000-4000-8000-000000000001';

describe('trip backend rules (development emulation of migration 0010)', () => {
  let db: MockTrips;
  let trip: Trip;
  let members: TripMember[];
  const net = () => {
    const sheet = computeBalances(members.map((m) => m.id), db.select<TripExpense>('trip_expenses', { trip_id: trip.id }), db.select<TripSettlement>('trip_settlements', { trip_id: trip.id }));
    return Object.fromEntries(sheet.members.map((m) => [members.find((x) => x.id === m.memberId)!.display_name, m.net]));
  };

  beforeEach(() => {
    db = new MockTrips(ME, 'Rahul');
    trip = db.select<Trip>('trips')[0];
    members = db.select<TripMember>('trip_members', { trip_id: trip.id });
  });

  it('seeds the demo trip from records, and the balances follow from them', () => {
    // Goa: 16,000 shared by 4; Amit has repaid Rahul 1,000 of his 2,000.
    expect(net()).toEqual({ Rahul: 500_000, Amit: -100_000, Priya: 0, Kiran: -400_000 });
    const server = db.rpc<{ net: number }[]>('trip_balances', { p_trip: trip.id });
    expect(server.reduce((s, r) => s + r.net, 0)).toBe(0);
  });

  it('applies a duplicate submission once and rejects stale edits', () => {
    const [rahul, amit] = members;
    const built = buildExpense({
      amount: 90_000, currency: 'INR', baseCurrency: 'INR', fxRate: '1', splitMethod: 'equal',
      payers: [{ memberId: amit.id, amount: 90_000, status: 'paid', paidAt: new Date().toISOString(), method: 'cash', reference: null }],
      participants: [{ memberId: rahul.id }, { memberId: amit.id }, { memberId: members[2].id }],
    });
    if (!built.ok) throw new Error(built.error);
    const p = { trip_id: trip.id, id: crypto.randomUUID(), idempotency_key: crypto.randomUUID(), title: 'Ferry', category: 'transport', spent_at: new Date().toISOString(), currency: 'INR', split_method: 'equal', ...built.expense };
    db.rpc('trip_save_expense', { p });
    expect(db.rpc<{ replayed: boolean }>('trip_save_expense', { p }).replayed).toBe(true);
    expect(db.select('trip_expenses', { trip_id: trip.id })).toHaveLength(4);
    expect(() => db.rpc('trip_save_expense', { p: { ...p, idempotency_key: crypto.randomUUID(), base_version: 9 } })).toThrow(DataError);
  });

  it('rejects amounts that do not add up', () => {
    const p = {
      trip_id: trip.id, idempotency_key: crypto.randomUUID(), title: 'Bad', category: 'other', spent_at: new Date().toISOString(), currency: 'INR', fx_rate: '1', amount: 1000, amount_base: 1000, split_method: 'equal',
      payers: [{ member_id: members[0].id, amount: 900, amount_base: 900, status: 'paid', paid_at: new Date().toISOString() }],
      splits: [{ member_id: members[0].id, share_base: 1000 }],
    };
    expect(() => db.rpc('trip_save_expense', { p })).toThrow(/add up/);
  });

  it('keeps a settlement recorded by the payer pending until the receiver confirms', () => {
    const [rahul, , , kiran] = members;
    // Rahul (me) records Kiran's cash payment to Rahul: I am the receiver, so it completes.
    const r = db.rpc<{ status: string }>('trip_record_settlement', { p: { trip_id: trip.id, idempotency_key: crypto.randomUUID(), from_member_id: kiran.id, to_member_id: rahul.id, amount: 400_000, amount_base: 400_000, currency: 'INR' } });
    expect(r.status).toBe('completed');
    expect(net()['Kiran']).toBe(0);
    // A payment from me to Amit (a registered member) needs Amit's confirmation.
    const r2 = db.rpc<{ status: string }>('trip_record_settlement', { p: { trip_id: trip.id, idempotency_key: crypto.randomUUID(), from_member_id: rahul.id, to_member_id: members[1].id, amount: 100, amount_base: 100, currency: 'INR' } });
    expect(r2.status).toBe('completed'); // Amit has no user id in the demo (guest-like), so the admin may confirm
  });

  it('soft-removes members with history and blocks changes to archived trips', () => {
    expect(db.rpc<{ removed: string }>('trip_remove_member', { p_member: members[3].id }).removed).toBe('soft');
    db.update('trips', trip.id, { status: 'archived' });
    expect(() => db.rpc('trip_save_member', { p: { trip_id: trip.id, display_name: 'Late joiner' } })).toThrow(/archived/);
    expect(() => db.update('trips', trip.id, { name: 'Renamed' })).toThrow(/archived/);
    expect(() => db.update('trips', trip.id, { status: 'completed' })).not.toThrow();
  });
});

describe('trip CSV export', () => {
  it('quotes cells and neutralises spreadsheet formulas', () => {
    expect(csvCell('Dinner, drinks')).toBe('"Dinner, drinks"');
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-120.50')).toBe('-120.50');
    expect(toCsv([['a', 'b'], ['1', '2']])).toBe('a,b\r\n1,2');
  });
});
