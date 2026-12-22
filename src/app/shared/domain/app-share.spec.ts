import { ABOUT_NEXORA, appInviteText, loginDetailsText, shareableReleases } from './app-share';

const rel = (version: string, url = `https://x.supabase.co/storage/v1/object/public/app-releases/nexora-${version}.apk`) => ({ version, apk_url: url, notes: '', released_at: '2026-12-16T00:00:00Z' });

describe('app share', () => {
  it('offers only the newest stored APKs', () => {
    expect(shareableReleases([rel('0.3.5'), rel('0.3.4'), rel('0.3.3')]).map((r) => r.version)).toEqual(['0.3.5', '0.3.4']);
    expect(shareableReleases([rel('0.3.5', '')])).toEqual([]);
  });

  it('invite has the about text, link and install steps', () => {
    const t = appInviteText(rel('0.3.5'));
    expect(t.startsWith(ABOUT_NEXORA)).toBe(true);
    expect(t).toContain('Download Nexora 0.3.5 (Android):\nhttps://x.supabase.co/storage/v1/object/public/app-releases/nexora-0.3.5.apk');
    expect(t).toContain('How to install');
    expect(appInviteText(null)).toBe(ABOUT_NEXORA);
  });

  it('login details name the username and password and ask to change it', () => {
    const t = loginDetailsText({ name: 'Asha Rao', username: 'asha.rao', password: '123456' }, rel('0.3.5'), 'About text');
    expect(t).toContain('Hi Asha, your Nexora account is ready.');
    expect(t).toContain('Username: asha.rao\nPassword: 123456');
    expect(t).toContain('set your own password');
    expect(t).toContain('nexora-0.3.5.apk');
    expect(t.endsWith('About text')).toBe(true);
  });
});
