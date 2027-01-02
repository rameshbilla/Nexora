import { beforeEach, describe, expect, it } from 'vitest';
import { ChitGroup, PortalChit } from '../../../shared/domain/chit-group';
import { todayIso } from '../../../shared/domain/day-math';
import { PortalCustomer } from '../../../shared/domain/portal';
import { devIdentity } from './mock-portal';
import { MockGateway } from './mock.gateway';

const as = (u: string) => (devIdentity.username = u);
let gw: MockGateway;
const rpc = async <T>(fn: string, a: Record<string, unknown> = {}) => (await gw.rpc<T>(fn, a)) as T;
const mine = async (): Promise<PortalChit[]> => (await rpc<PortalCustomer[]>('portal_data'))[0].chits!;
const groups = () => rpc<ChitGroup[]>('chit_owner_data');
beforeEach(() => { as(''); gw = new MockGateway(); });

describe('development chit groups', { timeout: 20_000 }, () => {
  it('shows a member only their own groups and money', async () => {
    as('kiran.tenant');
    const c = await mine();
    expect(c.map((x) => x.group.code).sort()).toEqual(['LC-10', 'SR-6']);
    expect(c.every((x) => x.member.full_name === 'Kiran Rao')).toBe(true);
    expect(JSON.stringify(c)).not.toContain('+91');
    for (const f of ['chit_owner_data', 'chit_payment_save', 'chit_request_decide', 'chit_result_save']) await expect(rpc(f, { p: {} })).rejects.toThrow('Only the owner');
    await expect(rpc('portal_receipt', { p_kind: 'chit', p_payment: 'chitpay-a-0-1' })).rejects.toThrow('not found');
    as('ravi.kumar');
    expect(await mine()).toEqual([]);
  });

  it('takes a request through review without touching the month or the result', async () => {
    as('kiran.tenant');
    const g = (await mine()).find((x) => x.group.code === 'LC-10')!;
    const ask = (i: number, accepted = true) => rpc<string>('chit_request_submit', { p_group: g.group.id, p_cycle: g.cycles[i].id, p_alt: null, p_reason: 'School fees', p_remarks: '', p_accepted: accepted });
    await expect(ask(0)).rejects.toThrow('final');
    await expect(ask(4)).rejects.toThrow('current month');
    await expect(ask(6, false)).rejects.toThrow('terms');
    const id = await ask(6);
    await expect(ask(6)).rejects.toThrow('already asked');
    as('');
    await rpc('chit_request_decide', { p_request: id, p_status: 'approved', p_remarks: '' });
    const lc = (await groups()).find((x) => x.code === 'LC-10')!;
    expect(lc.cycles[6].selection).toBe('none');
    expect(lc.results.length).toBe(4);
    as('kiran.tenant');
    await expect(rpc('chit_request_withdraw', { p_request: id })).rejects.toThrow('no longer');
  });

  it('gives a member with a known mobile the login that exists', async () => {
    const id = await rpc<string>('chit_group_save', { p: { ...(await groups())[0], id: undefined, code: 'NEW' } });
    const m = await rpc<string>('chit_member_save', { p: { group_id: id, full_name: 'Ravi', mobile: '+919876543210' } });
    expect(await rpc('chit_member_login', { p_member: m })).toBe('cust-2');
    as('ravi.kumar');
    expect(await mine()).toEqual([]); // still a draft
    as('');
    await expect(rpc('chit_group_set_status', { p_group: id, p_status: 'active', p_confirmed: true })).rejects.toThrow('members');
  });

  it('keeps payments inside what is due', async () => {
    const g = (await groups()).find((x) => x.code === 'SR-6')!;
    const p = { id: 'x1', member_id: g.members[0].id, cycle_id: g.cycles[1].id, amount: 5_000_01, paid_on: todayIso(), method: 'upi' };
    await expect(rpc('chit_payment_save', { p })).rejects.toThrow('more than is left');
    await rpc('chit_payment_save', { p: { ...p, amount: 5_000_00 } });
    await rpc('chit_payment_save', { p: { ...p, amount: 5_000_00 } });
    expect((await groups()).find((x) => x.code === 'SR-6')!.payments.length).toBe(7);
  });
});
