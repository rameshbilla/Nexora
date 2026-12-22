/**
 * Texts for inviting people to Nexora and sending a new user their sign-in details.
 * Pure (no Angular), so it is easy to test and to keep in one place.
 */

/** A published APK (public.app_releases), as app_releases_since returns it. */
export interface ReleaseInfo {
  version: string;
  apk_url: string;
  notes: string;
  released_at: string;
  mandatory?: boolean;
}

/** The release script keeps only the newest APK files, so older links no longer download. */
export const KEPT_APKS = 2;

/** What Nexora is, in a few lines (sent with every invite). */
export const ABOUT_NEXORA = [
  'Nexora — Your Life. Your Money. One Place.',
  '',
  'A personal money and life organiser for your phone:',
  '• Bank balances, cards and transactions read from bank SMS (on your phone, no bank login)',
  '• Bills, EMIs, insurance and subscriptions with reminders',
  '• Daily money, chits, lending, bank interest and net worth',
  '• Notes, documents, warranties and a Personal Vault',
  '• Smart Links: Drive files, important emails, messages and websites in one place',
  '• Passwords and card details encrypted on your phone only',
].join('\n');

/** Steps to install an APK that is not from the Play Store. */
export const INSTALL_STEPS = [
  'How to install (Android):',
  '1. Open the link and download the APK.',
  '2. Open the downloaded file and tap Install.',
  '3. If Android asks, allow installing apps from this source (browser or file manager).',
].join('\n');

/** Newest first; only releases whose APK is still stored. */
export function shareableReleases(list: readonly ReleaseInfo[]): ReleaseInfo[] {
  return list.filter((r) => /^https:\/\//.test(r.apk_url ?? '')).slice(0, KEPT_APKS);
}

/** Invite: about text, the download link and how to install. */
export function appInviteText(release: Pick<ReleaseInfo, 'version' | 'apk_url'> | null, about: string = ABOUT_NEXORA): string {
  const parts = [about.trim()];
  if (release) parts.push(`Download Nexora ${release.version} (Android):\n${release.apk_url}`, INSTALL_STEPS);
  return parts.join('\n\n');
}

export interface LoginDetails {
  name: string;
  username: string;
  password: string;
}

/**
 * Sign-in details for a new (or reset) account: username, the one-time default password,
 * that it must be changed at first sign-in, plus the download link and the about text.
 */
export function loginDetailsText(d: LoginDetails, release: Pick<ReleaseInfo, 'version' | 'apk_url'> | null, about: string = ABOUT_NEXORA): string {
  const first = d.name.trim().split(/\s+/)[0] || 'there';
  const lines = [
    `Hi ${first}, your Nexora account is ready.`,
    '',
    `Username: ${d.username}`,
    `Password: ${d.password}`,
    '',
    'Sign in with these details. You will be asked to set your own password the first time, so only you know it.',
  ];
  if (release) lines.push('', `Download Nexora ${release.version} (Android):`, release.apk_url, '', INSTALL_STEPS);
  lines.push('', about.trim());
  return lines.join('\n');
}
