import { beforeEach, describe, expect, it } from 'vitest';
import { PortalCustomer, portalOverview } from '../../../shared/domain/portal';
import type { CustomerRow, NewInvite } from '../../../features/customers/customers.service';
import type { IssuedReceipt } from '../../../features/portal/portal-pdf';
import { DEV_INVITE_CODE, devIdentity } from './mock-portal';
import { MockGateway } from './mock.gateway';

const as = (u: string) => (devIdentity.username = u);
let gw: MockGateway;
const mine = async () => (await gw.rpc<PortalCustomer[]>('portal_data')) as PortalCustomer[];

beforeEach(() => { as(''); gw = new MockGateway(); });

describe('development portal', () => {
  it('shows each customer only their own records, and nothing of the owner’s tables', async () => {
    as('kiran.tenant');
    const [k] = await mine();
    expect([k.agreements.length, k.loans.length]).toEqual([1, 0]);
    expect(portalOverview([k], '2100-01-01').rents[0].paid).toBe(43_000_00);
    for (const t of ['rental_payments', 'lending_records', 'transactions', 'notes'] as const) expect(await gw.list(t)).toEqual([]);
    await expect(gw.rpc('customers_overview')).rejects.toThrow('Only the owner');
    await expect(gw.rpc('portal_receipt', { p_kind: 'rent', p_payment: 'rent-y-ff-0' })).rejects.toThrow('not found');
    as('sita.devi');
    const [s] = await mine();
    expect([s.agreements.length, s.loans.length, s.name]).toEqual([1, 1, 'Sita Devi']);
  });

  it('keeps a receipt number, and cancels it when the payment is reversed', async () => {
    const get = async () => (await gw.rpc<IssuedReceipt>('portal_receipt', { p_kind: 'rent', p_payment: 'rent-y-gf-3' })) as IssuedReceipt;
    const r = await get();
    expect(r.snapshot).toMatchObject({ rent: 12_000_00, previous_pending: 12_000_00, remaining: 5_000_00, advance: 0 });
    expect((await get()).receipt_no).toBe(r.receipt_no);
    await gw.update('rental_payments', 'rent-y-gf-3', { status: 'reversed' });
    await expect(get()).rejects.toThrow('verified');
    as('kiran.tenant');
    expect((await mine())[0].receipts.map((x) => x.status)).toEqual(['void']);
  });

  it('activates once, and blocks and reopens the account', async () => {
    const act = () => gw.invoke<{ username: string }>('customer-access', { action: 'activate', code: DEV_INVITE_CODE, password: 'abcd1234' });
    expect(await act()).toEqual({ username: 'lakshmi.prasad' });
    await expect(act()).rejects.toThrow('already used');
    await gw.invoke('customer-status', { customer_id: 'cust-4', status: 'suspended', reason: 'Rent not paid' });
    expect(devIdentity.blocked('lakshmi.prasad')?.reason).toBe('Rent not paid');
    await gw.invoke('customer-status', { customer_id: 'cust-4', status: 'active', reason: '' });
    expect(devIdentity.blocked('lakshmi.prasad')).toBeNull();
    const reset = (await gw.rpc<NewInvite>('customer_invite', { p_customer: 'cust-4' })) as NewInvite;
    expect(reset.kind).toBe('reset');
    expect(((await gw.rpc<CustomerRow[]>('customers_overview')) as CustomerRow[]).every((c) => !('code' in (c.invite ?? {})))).toBe(true);
  });
});
