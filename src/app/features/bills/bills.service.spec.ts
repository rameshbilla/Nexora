import { TestBed } from '@angular/core/testing';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { BillsService } from './bills.service';

describe('BillsService (with synthetic dev data)', () => {
  let svc: BillsService;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: DataGateway, useClass: MockGateway }] });
    svc = TestBed.inject(BillsService);
    await svc.load();
  });

  it('lists open bills soonest first', () => {
    const due = svc.upcoming().map((v) => v.bill.due_date);
    expect(due.length).toBeGreaterThan(0);
    expect([...due].sort()).toEqual(due);
    expect(svc.upcoming().every((v) => v.status !== 'paid')).toBe(true);
  });

  it('marks a bill paid after a confirmed payment and rolls the next cycle', async () => {
    const v = svc.upcoming().find((x) => x.bill.provider === 'Jio Postpaid')!;
    await svc.recordPayment(v.bill, { amount: v.bill.expected_amount, paidAt: new Date().toISOString(), reference: 'TEST1', transactionId: null });
    expect(svc.view(v.bill.id)!.status).toBe('paid');
    const next = svc.views().filter((x) => x.bill.provider === 'Jio Postpaid');
    expect(next.length).toBe(2);
  });

  it('records a partial payment without marking paid', async () => {
    const v = svc.upcoming().find((x) => x.bill.provider === 'SBI Card')!;
    await svc.recordPayment(v.bill, { amount: 1000_00, paidAt: new Date().toISOString(), reference: null, transactionId: null });
    expect(svc.view(v.bill.id)!.status).toBe('partially_paid');
  });
});
