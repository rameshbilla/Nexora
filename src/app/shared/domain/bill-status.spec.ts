import { computeBillStatus, nextDueDate } from './bill-status';
import { bill, payment } from './testing/factories';

const today = new Date(2026, 3, 15); // 15 Apr 2026

describe('computeBillStatus', () => {
  it('is upcoming more than 3 days out', () => {
    expect(computeBillStatus(bill({ due_date: '2026-04-25' }), [], today).status).toBe('upcoming');
  });

  it('is due_soon within 3 days', () => {
    expect(computeBillStatus(bill({ due_date: '2026-04-18' }), [], today).status).toBe('due_soon');
  });

  it('is overdue after the due date', () => {
    expect(computeBillStatus(bill({ due_date: '2026-04-10' }), [], today).status).toBe('overdue');
  });

  it('is paid only when confirmed payments cover the amount', () => {
    const b = bill({ id: 'b1' });
    expect(computeBillStatus(b, [payment({ bill_id: 'b1' })], today).status).toBe('paid');
  });

  it('never marks paid from an unconfirmed payment', () => {
    const b = bill({ id: 'b1', due_date: '2026-04-10' });
    const v = computeBillStatus(b, [payment({ bill_id: 'b1', confirmed: false, match_method: 'ai_suggested' })], today);
    expect(v.status).toBe('unconfirmed');
    expect(v.paidAmount).toBe(0);
  });

  it('is partially paid when confirmed payments fall short', () => {
    const b = bill({ id: 'b1' });
    expect(computeBillStatus(b, [payment({ bill_id: 'b1', paid_amount: 1000_00 })], today).status).toBe('partially_paid');
  });

  it('ignores deleted payments and other bills', () => {
    const b = bill({ id: 'b1', due_date: '2026-04-25' });
    const ps = [payment({ bill_id: 'b1', deleted_at: '2026-04-01T00:00:00Z' }), payment({ bill_id: 'other' })];
    expect(computeBillStatus(b, ps, today).status).toBe('upcoming');
  });
});

describe('nextDueDate', () => {
  it('rolls forward by recurrence, clamping month ends', () => {
    expect(nextDueDate('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(nextDueDate('2026-04-20', 'quarterly')).toBe('2026-07-20');
    expect(nextDueDate('2026-04-20', 'none')).toBeNull();
  });
});
