import { TestBed } from '@angular/core/testing';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { addDays, toIsoDate } from '../../shared/domain/dates';
import { BillsService } from './bills.service';
import { ConsumerNumbersService } from './consumer-numbers.service';
import { UtilityBillsService } from './utility-bills.service';

/** Synthetic dev data: "Airtel Xstream Fiber" internet bill, consumer number ending 7712. */
describe('UtilityBillsService', () => {
  let bills: BillsService;
  let utility: UtilityBillsService;

  beforeEach(async () => {
    // In-memory localStorage for the test environment (Node has none); a fresh one per test.
    const m = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } },
    });
    TestBed.configureTestingModule({ providers: [{ provide: DataGateway, useClass: MockGateway }] });
    bills = TestBed.inject(BillsService);
    utility = TestBed.inject(UtilityBillsService);
    await bills.load();
    const airtel = bills.upcoming().find((v) => v.bill.provider === 'Airtel Xstream Fiber')!.bill;
    await TestBed.inject(ConsumerNumbersService).set(airtel, '2012347712');
  });

  const airtel = () => bills.views().filter((v) => v.bill.provider === 'Airtel Xstream Fiber');

  it('updates the open bill with the amount and due date from the biller SMS', async () => {
    const open = airtel()[0].bill;
    const due = toIsoDate(addDays(new Date(`${open.due_date}T12:00:00`), 3));
    const [d, m, y] = [due.slice(8), due.slice(5, 7), due.slice(0, 4)];
    const r = await utility.fromMessage(`Your Airtel Xstream Fiber bill of Rs 1,178.82 for account 2012347712 is due on ${d}-${m}-${y}.`, new Date(), 'm1');
    expect(r.kind).toBe('updated');
    const v = bills.view(open.id)!;
    expect(v.bill.expected_amount).toBe(117882);
    expect(v.bill.due_date).toBe(due);
  });

  it('marks the bill paid from the payment receipt SMS, once', async () => {
    const open = airtel()[0].bill;
    const text = `Thank you for your payment of Rs ${open.expected_amount / 100} towards Airtel account 2012347712.`;
    expect((await utility.fromMessage(text, new Date(), 'm2')).kind).toBe('paid');
    expect(bills.view(open.id)!.status).toBe('paid');
    expect((await utility.fromMessage(text, new Date(), 'm2')).kind).toBe('none');
  });

  it('ignores bills for a different consumer number', async () => {
    const r = await utility.fromMessage('Your Airtel Xstream Fiber bill of Rs 999 for account 5555555555 is due on 28-12-2026.', new Date(), 'm3');
    expect(r.kind).toBe('none');
  });
});
