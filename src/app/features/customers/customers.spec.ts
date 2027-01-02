import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway } from '../../core/data/data-gateway';
import { customerTotals, filterCustomers, noticeStatus } from './customer-labels';
import { CustomerRow, CustomersService } from './customers.service';

const row = (over: Partial<CustomerRow>) => ({ id: '1', customer_code: 'NX-0001', full_name: 'Kiran Rao', mobile: '+919000000001', email: '', username: 'kiran', roles: ['tenant'], status: 'active', ...over }) as CustomerRow;
const LIST = [row({}), row({ id: '2', full_name: 'Ravi', username: 'ravi', mobile: '+919876543210', roles: ['borrower'], status: 'suspended', customer_code: 'NX-0002' }), row({ id: '3', full_name: 'Sita', username: 'sita', mobile: '+919111111111', roles: ['borrower', 'tenant'], status: 'invited', customer_code: 'NX-0003' })];

describe('customer list', () => {
  it('counts each customer in one role group', () => {
    expect(customerTotals(LIST)).toEqual({ total: 3, active: 1, inactive: 2, tenants: 1, borrowers: 1, chit: 0, combined: 1 });
  });
  it('searches name, ID, username and mobile, with the filter', () => {
    const ids = (q: string, f: Parameters<typeof filterCustomers>[2] = 'all') => filterCustomers(LIST, q, f).map((c) => c.id);
    expect(ids('98765 43210')).toEqual(['2']);
    expect(ids('nx-0003')).toEqual(['3']);
    expect(ids('', 'inactive')).toEqual(['2', '3']);
    expect(ids('', 'both')).toEqual(['3']);
    expect(ids('kiran', 'borrower')).toEqual([]);
  });
  it('never says "delivered"', () => {
    const n = { at: '', kind: 'rent_due', title: '', saved: true, read_at: null, push_sent_at: 'x', push_accepted: 1 };
    expect(noticeStatus(n)).toContain('delivery not confirmed');
    expect(noticeStatus({ ...n, push_accepted: 0 })).toContain('No phone notification');
    expect(noticeStatus({ ...n, push_sent_at: null, push_accepted: null })).toBe('In the app. Not read yet');
  });
});

describe('who is an owner', () => {
  it('is decided by the server, for this account only, and is false when the server cannot be asked', async () => {
    let user = 'a';
    const rpc = vi.fn(async (): Promise<unknown> => true);
    TestBed.configureTestingModule({ providers: [{ provide: DataGateway, useValue: { rpc } }, { provide: AuthService, useValue: { userId: () => user } }] });
    const s = TestBed.inject(CustomersService);
    expect(s.isOwner()).toBe(false);
    expect(await s.checkOwner()).toBe(true);
    user = 'b';
    rpc.mockResolvedValueOnce(false);
    expect(await s.checkOwner()).toBe(false);
    user = 'c';
    rpc.mockRejectedValueOnce(new Error('offline'));
    expect(await s.checkOwner()).toBe(false);
  });
});
