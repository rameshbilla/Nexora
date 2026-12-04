import { duplicateCopies } from './dedupe';
import { txn } from './testing/factories';

describe('duplicateCopies', () => {
  it('sets aside a second copy with the same reference, keeping the categorised one', () => {
    const a = txn({ id: 'a', amount: 500_00, reference: '633612345678', created_at: '2026-12-01T10:00:00Z', txn_at: '2026-12-01T10:00:00Z' });
    const b = txn({ id: 'b', amount: 500_00, reference: '633612345678', category_id: 'c1', created_at: '2026-12-01T10:05:00Z', txn_at: '2026-12-01T10:01:00Z' });
    expect(duplicateCopies([a, b])).toEqual(['a']);
  });

  it('keeps payments with different or missing references, or other amounts', () => {
    const a = txn({ id: 'a', amount: 500_00, reference: '633612345678' });
    expect(duplicateCopies([a, txn({ id: 'b', amount: 500_00, reference: '633612345679' })])).toEqual([]);
    expect(duplicateCopies([a, txn({ id: 'c', amount: 600_00, reference: '633612345678' })])).toEqual([]);
    expect(duplicateCopies([txn({ id: 'd', amount: 500_00, reference: null }), txn({ id: 'e', amount: 500_00, reference: null })])).toEqual([]);
  });
});
