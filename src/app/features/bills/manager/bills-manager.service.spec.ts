import { TestBed } from '@angular/core/testing';
import { AuthBackend } from '../../../core/auth/auth-backend';
import { DevAuthBackend } from '../../../core/auth/dev-auth.backend';
import { DataGateway } from '../../../core/data/data-gateway';
import { MockGateway } from '../../../core/data/dev/mock.gateway';
import { DataStore } from '../../../core/state/data-store';
import { monthOf, monthStart, pendingOf, shiftMonth } from '../../../shared/domain/bills-manager';
import { addDaysIso, todayIso } from '../../../shared/domain/day-math';
import { Bill, NewRow } from '../../../shared/models/domain';
import { PAY_CASH, PAY_NONE, PaymentLinkService } from '../../money/shared/payment-link.service';
import { BillsService } from '../bills.service';
import { BillPaymentInput, BillsManagerService } from './bills-manager.service';

describe('BillsManagerService (with synthetic dev data)', { timeout: 20_000 }, () => {
  let svc: BillsManagerService;
  let store: DataStore;
  const today = todayIso();
  const cat = (slug: string) => svc.categories().find((c) => c.slug === slug)!.id;
  const live = () => store.transactions.items().filter((t) => !t.deleted_at);
  const pay = (amount: number, o: Partial<BillPaymentInput> = {}): BillPaymentInput => ({ amount, paidOn: today, method: 'cash', source: PAY_CASH, reference: '', notes: '', ...o });
  const newBill = (o: Partial<NewRow<'bills'>> = {}): Promise<Bill> =>
    svc.addBill({ name: 'Test power', provider: 'Test Board', bill_type: 'electricity', category_id: cat('electricity'), consumer_ref_last4: null, expected_amount: 1000_00, due_date: addDaysIso(today, 5), recurrence: 'none', autopay: false, status: 'confirmed', ...o });
  const template = (o: Partial<NewRow<'recurring_bill_templates'>> = {}): NewRow<'recurring_bill_templates'> => ({
    name: 'Broadband', category_id: cat('internet'), bill_type: 'internet', provider: 'Net Co', consumer_ref_last4: null, frequency: 'monthly', interval_count: 1, interval_unit: 'month', start_date: today, first_due_date: today,
    end_date: null, amount_type: 'fixed', amount: 799_00, payment_method: null, autopay: false, notes: '', status: 'active', remind_on: true, remind_days: [0], unit: '', default_qty: null, unit_price: null, auto_entries: false, due_after_days: 5, generated_until: null, ...o,
  });

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: DataGateway, useClass: MockGateway }, { provide: AuthBackend, useClass: DevAuthBackend }] });
    svc = TestBed.inject(BillsManagerService);
    store = TestBed.inject(DataStore);
    await svc.load();
  });

  it('adds the built-in categories once', async () => {
    expect(svc.categories()).toHaveLength(16);
    await svc.load(true);
    expect(svc.categories()).toHaveLength(16);
    await Promise.all(svc.categories().map((c) => TestBed.inject(DataGateway).deleteRow('bill_categories', c.id)));
    await store.billCategories.load(true);
    await Promise.all([svc.load(), svc.load(), svc.load(true)]);
    expect(svc.categories()).toHaveLength(16);
    await expect(svc.saveCategory(null, { name: 'milk bill', icon: 'star', color: 'blue', description: '', active: true })).rejects.toThrow('already have');
  });

  it('two payments settle a bill, each with one linked expense', async () => {
    const b = await newBill();
    const n = live().length;
    const first = await svc.addPayment(b.id, pay(400_00));
    expect(svc.view(b.id)!.status).toBe('partially_paid');
    expect(pendingOf(svc.view(b.id)!)).toBe(600_00);
    await svc.addPayment(b.id, pay(600_00));
    expect(svc.view(b.id)!.status).toBe('paid');
    expect(live()).toHaveLength(n + 2);
    const t = live().find((x) => x.id === first.transaction_id)!;
    expect(t).toMatchObject({ amount: 400_00, direction: 'debit', counterparty: 'Test power' });
    expect(store.categories.items().find((c) => c.id === t.category_id)?.name).toBe('Electricity');
    expect(TestBed.inject(PaymentLinkService).billPaymentOf(t.id)?.bill.id).toBe(b.id);
  });

  it('refuses more than is pending, future dates and payments on cancelled bills', async () => {
    const b = await newBill();
    await expect(svc.addPayment(b.id, pay(1000_01))).rejects.toThrow('pending');
    await expect(svc.addPayment(b.id, pay(1_00, { paidOn: addDaysIso(today, 1) }))).rejects.toThrow('future');
    await svc.setCancelled(b, true);
    await expect(svc.addPayment(b.id, pay(1_00))).rejects.toThrow('cancelled');
    expect(svc.view(b.id)!.status).toBe('cancelled');
  });

  it('editing a payment updates its expense; deleting it restores the balance', async () => {
    const b = await newBill();
    const p = await svc.addPayment(b.id, pay(1000_00));
    const n = live().length;
    await svc.updatePayment(p, pay(250_00, { notes: 'typo' }));
    expect(live()).toHaveLength(n);
    expect(live().find((t) => t.id === p.transaction_id)!.amount).toBe(250_00);
    expect(pendingOf(svc.view(b.id)!)).toBe(750_00);
    await svc.removePayment(svc.paymentsOf(b.id)[0]);
    expect(live()).toHaveLength(n - 1);
    expect(pendingOf(svc.view(b.id)!)).toBe(1000_00);
    expect(svc.paymentsOf(b.id)).toEqual([]);
  });

  it('links an existing bank transaction instead of adding the expense again, and keeps it on delete', async () => {
    const txn = live().find((t) => t.counterparty === 'BSES Rajdhani')!;
    const b = await newBill({ expected_amount: txn.amount });
    const n = live().length;
    const p = await svc.addPayment(b.id, pay(txn.amount, { transaction: txn }));
    expect(live()).toHaveLength(n);
    expect(p.transaction_id).toBe(txn.id);
    await svc.removePayment(p);
    expect(live()).toHaveLength(n);
  });

  it('"Don’t add to Finance" keeps the payment without an expense', async () => {
    const b = await newBill();
    const n = live().length;
    await svc.addPayment(b.id, pay(1000_00, { source: PAY_NONE }));
    expect(live()).toHaveLength(n);
    expect(svc.view(b.id)!.status).toBe('paid');
  });

  it('deleting a bill keeps the expense; the amount cannot drop below what is paid', async () => {
    const b = await newBill();
    await svc.addPayment(b.id, pay(500_00));
    await expect(svc.updateBill(b, { expected_amount: 499_00 })).rejects.toThrow('already paid');
    const n = live().length;
    await svc.removeBill(b);
    expect(svc.view(b.id)).toBeUndefined();
    expect(live()).toHaveLength(n);
  });

  it('bills are never marked paid by matching alone', async () => {
    const b = await newBill({ provider: 'BSES Rajdhani', expected_amount: 1850_00, due_date: today });
    await TestBed.inject(BillsService).autoMatchAll();
    expect(svc.paymentsOf(b.id)).toEqual([]);
  });

  it('creates each cycle once, keeps old bills when the template changes, and pauses / resumes', async () => {
    const start = monthStart(shiftMonth(monthOf(today), -2));
    const { template: t, bill } = await svc.addTemplate(template({ start_date: start, first_due_date: start }), {});
    const mine = () => svc.views().filter((v) => v.bill.template_id === t.id);
    const n = mine().length;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(mine().every((v) => v.status !== 'paid')).toBe(true);
    await svc.run();
    await svc.run();
    expect(mine()).toHaveLength(n);
    await svc.updateTemplate(svc.template(t.id)!, { amount: 999_00, name: 'Fibre' });
    expect(mine().every((v) => v.bill.expected_amount === 799_00 && v.bill.name === 'Broadband')).toBe(true);
    await svc.updateBill(bill!, { expected_amount: 650_00 });
    expect(svc.template(t.id)!.amount).toBe(999_00);
    // A deleted bill is not created again.
    await svc.removeBill(bill!);
    await svc.run();
    expect(mine()).toHaveLength(n - 1);
    await svc.setTemplateStatus(svc.template(t.id)!, 'paused');
    await store.billTemplates.patch(t.id, { generated_until: start });
    await svc.run();
    expect(mine()).toHaveLength(n - 1);
    await svc.setTemplateStatus(svc.template(t.id)!, 'active');
    expect(mine().length).toBeLessThanOrEqual(n);
  });

  it('a variable bill carries an estimate until the real amount is entered with the payment', async () => {
    const start = monthStart(shiftMonth(monthOf(today), -1));
    const { template: t } = await svc.addTemplate(template({ start_date: start, first_due_date: start, amount_type: 'variable', amount: 700_00 }), {});
    const est = svc.views().find((v) => v.bill.template_id === t.id && v.bill.amount_estimated)!;
    expect(est.bill.expected_amount).toBe(700_00);
    await svc.addPayment(est.bill.id, pay(700_00, { billAmount: 820_00 }));
    const after = svc.view(est.bill.id)!;
    expect([after.status, pendingOf(after), after.bill.amount_estimated]).toEqual(['partially_paid', 120_00, false]);
  });

  it('milk: days add up to one monthly bill; a day can be paid on its own', async () => {
    const { template: t } = await svc.addTemplate(template({ name: 'Milk', category_id: cat('milk'), bill_type: 'other', frequency: 'daily', start_date: today, unit: 'litre', default_qty: 1, unit_price: 60_00 }), null);
    const e = await svc.addEntry(t, { date: today, quantity: 1.5, unitPrice: 60_00, vendor: '', notes: '' });
    await svc.addEntry(t, { date: today, quantity: 0.5, unitPrice: 62_00, vendor: 'Shop', notes: '' });
    const bill = () => svc.monthBill(t.id, monthOf(today))!;
    expect(e.amount).toBe(90_00);
    expect(bill().bill.expected_amount).toBe(121_00);
    expect(svc.views().filter((v) => v.bill.template_id === t.id)).toHaveLength(1);
    await svc.addPayment(bill().bill.id, pay(90_00, { dailyEntryId: e.id }));
    expect(svc.entryPaid(e)).toBe(true);
    await expect(svc.removeEntry(t, e)).rejects.toThrow('already paid');
    await expect(svc.removeBill(bill().bill)).rejects.toThrow('daily entries');
    const other = svc.entriesOf(t.id).find((x) => x.id !== e.id)!;
    await svc.updateEntry(t, other, { date: today, quantity: 1, unitPrice: 62_00, vendor: '', notes: '' });
    expect(pendingOf(bill())).toBe(62_00);
  });

  it('a daily item that adds itself fills missed days once and leaves skipped days empty', async () => {
    const start = addDaysIso(today, -4);
    const { template: t } = await svc.addTemplate(template({ name: 'Paper', category_id: cat('newspaper'), bill_type: 'other', frequency: 'daily', start_date: start, first_due_date: start, unit: 'paper', default_qty: 1, unit_price: 7_00, auto_entries: true }), null);
    expect(svc.entriesOf(t.id)).toHaveLength(5);
    await svc.removeEntry(t, svc.entriesOf(t.id)[1]);
    await store.billTemplates.patch(t.id, { generated_until: null });
    await svc.run();
    expect(svc.entriesOf(t.id)).toHaveLength(4);
    expect(svc.monthsOf(t.id).reduce((s, m) => s + m.amount, 0)).toBe(28_00);
  });

  it('turns an older repeating bill into a template without losing or doubling bills', async () => {
    const old = svc.simpleRepeating().find((b) => b.provider === 'Jio Postpaid')!;
    const t = await svc.convert(old);
    expect(svc.view(old.id)!.bill).toMatchObject({ template_id: t.id, recurrence: 'none' });
    const months = svc.views().filter((v) => v.bill.template_id === t.id).map((v) => monthOf(v.bill.due_date));
    expect(new Set(months).size).toBe(months.length);
  });

  it('moves bills to Other when their category is deleted', async () => {
    const c = await svc.saveCategory(null, { name: 'Gym', icon: 'fitness-outline', color: 'red', description: '', active: true });
    const b = await newBill({ category_id: c.id });
    await svc.removeCategory(c);
    expect(svc.category(svc.view(b.id)!.bill)?.slug).toBe('other');
    await expect(svc.removeCategory(svc.categories().find((x) => x.slug === 'milk')!)).rejects.toThrow('Built-in');
  });
});
