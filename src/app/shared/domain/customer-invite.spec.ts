import { describe, expect, it } from 'vitest';
import { activationLink, inviteStatus, inviteText, readCode, showCode, suggestUsername } from './customer-invite';

const CODE = 'ABCDEFGHJKLMNP23';
const base = { name: 'Kiran Kumar', owner: 'Rahul', username: 'kiran.kumar', mobile: '+91 90000 00001', kind: 'activate' as const, code: CODE, expires: '5 Jan 2027', webUrl: '', apkUrl: 'https://x.test/n.apk' };

describe('customer invitation', () => {
  it('reads a code however it was pasted', () => {
    for (const s of [CODE, showCode(CODE), ' abcd-efgh-jklm-np23 ', activationLink(CODE, 'https://p.test/'), inviteText(base), inviteText({ ...base, webUrl: 'https://p.test' })]) expect(readCode(s)).toBe(CODE);
    for (const s of ['', 'hello', 'ABCD-EFGH', '0000-1111-IIII-OOOO', CODE + 'X']) expect(readCode(s)).toBeNull();
  });

  it('keeps the code out of the part of a link that reaches a server', () => {
    const u = new URL(activationLink(CODE, 'https://p.test'));
    expect(u.pathname + u.search).toBe('/');
    expect(u.hash).toBe(`#${showCode(CODE)}`);
  });

  it('never sends a password, and names the sign-in and expiry', () => {
    const t = inviteText(base);
    expect(t).toContain('kiran.kumar');
    expect(t).toContain('5 Jan 2027');
    expect(t).not.toMatch(/password:|123456/i);
  });

  it('reports the link honestly', () => {
    const now = new Date('2027-01-01T00:00:00Z');
    const i = { id: '1', kind: 'activate' as const, created_at: '', expires_at: '2027-01-05T00:00:00Z', used_at: null, revoked_at: null, shared_at: null, shared_via: null };
    expect(inviteStatus(null, now)).toBe('none');
    expect(inviteStatus(i, now)).toBe('ready');
    expect(inviteStatus({ ...i, shared_at: 'x' }, now)).toBe('shared');
    expect(inviteStatus({ ...i, expires_at: '2026-12-31T00:00:00Z' }, now)).toBe('expired');
    expect(inviteStatus({ ...i, used_at: 'x', revoked_at: 'x' }, now)).toBe('used');
  });

  it('suggests free usernames', () => {
    expect(suggestUsername('Kiran Kumar', new Set(['kiran.kumar']))).toBe('kiran.kumar2');
    expect(suggestUsername('రమేష్')).toBe('customer');
    expect(suggestUsername('Al')).toBe('al.user');
  });
});
