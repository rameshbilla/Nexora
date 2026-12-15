import { ApiError } from './api';
import { MockAdminApi } from './api.mock';

async function signIn(api: MockAdminApi, email: string): Promise<string> {
  const { challenge } = await api.call<{ challenge: string }>('auth.login', { email, password: 'x' }, null);
  const { token } = await api.call<{ token: string }>('auth.verify', { challenge, code: '123456' }, null);
  return token;
}

describe('development mock backend', () => {
  const api = new MockAdminApi();

  it('needs a session for everything except sign-in', async () => {
    await expect(api.call('users.list', {}, null)).rejects.toMatchObject({ status: 401 });
  });

  it('local shortcut admin / admin123 opens the Super Admin; a wrong password does not', async () => {
    const { challenge } = await api.call<{ challenge: string }>('auth.login', { email: 'admin', password: 'admin123' }, null);
    const me = await api.call<{ admin: { role: string } }>('auth.verify', { challenge, code: '123456' }, null);
    expect(me.admin.role).toBe('super_admin');
    await expect(api.call('auth.login', { email: 'admin', password: 'admin' }, null)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects a wrong two-factor code', async () => {
    const { challenge } = await api.call<{ challenge: string }>('auth.login', { email: 'admin@nexora.test', password: 'x' }, null);
    await expect(api.call('auth.verify', { challenge, code: '000000' }, null)).rejects.toBeInstanceOf(ApiError);
  });

  it('applies the role matrix: a Support Admin cannot block users or send notifications', async () => {
    const token = await signIn(api, 'support@nexora.test');
    await expect(api.call('users.set_status', { id: 'x', status: 'blocked', reason: 'abuse' }, token)).rejects.toMatchObject({ status: 403 });
    await expect(api.call('notifications.send', {}, token)).rejects.toMatchObject({ status: 403 });
    await expect(api.call('audit.search', {}, token)).rejects.toMatchObject({ status: 403 });
    const page = await api.call<{ total: number }>('users.list', {}, token);
    expect(page.total).toBeGreaterThan(0);
  });

  it('does not show record counts to support staff without a user grant', async () => {
    const token = await signIn(api, 'support@nexora.test');
    const { rows } = await api.call<{ rows: { id: string }[] }>('users.list', { sort: 'oldest' }, token);
    const details = await Promise.all(rows.slice(0, 10).map((r) => api.call<{ counts: unknown; counts_source: string | null }>('users.get', { id: r.id }, token)));
    for (const d of details) expect(d.counts === null || d.counts_source === 'user_grant').toBe(true);
  });

  it('a Content Admin manages templates but cannot see users', async () => {
    const token = await signIn(api, 'content@nexora.test');
    await expect(api.call('users.list', {}, token)).rejects.toMatchObject({ status: 403 });
    const t = await api.call<{ id: string }>('templates.create', { name: 'Hi', kind: 'announcement', title: 'Hello', body: '', link: null }, token);
    expect(t.id).toBeTruthy();
  });

  it('refuses a send when the audience changed since the preview', async () => {
    const token = await signIn(api, 'admin@nexora.test');
    const { recipients } = await api.call<{ recipients: number }>('notifications.preview', { audience: { type: 'all' } }, token);
    await expect(
      api.call('notifications.send', { kind: 'announcement', title: 'x', body: '', audience: { type: 'all' }, expected_recipients: recipients + 1 }, token),
    ).rejects.toMatchObject({ code: 'audience_changed' });
  });

  it('keeps at least one active Super Admin', async () => {
    const token = await signIn(api, 'super@nexora.test');
    const admins = await api.call<{ id: string; role: string; email: string }[]>('admins.list', {}, token);
    const me = admins.find((a) => a.email === 'super@nexora.test')!;
    await expect(api.call('admins.update', { id: me.id, role: 'admin' }, token)).rejects.toMatchObject({ status: 403 });
  });
});
