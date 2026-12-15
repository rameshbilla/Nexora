import { assert, assertEquals, assertFalse, assertRejects } from '@std/assert';
import {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  hashPassword,
  needsRehash,
  otpauthUri,
  passwordProblem,
  randomToken,
  toB64,
  randomBytes,
  totpCode,
  verifyPassword,
  verifyTotp,
} from '../_shared/admin/crypto.ts';
import { ADMIN_ROLES, ALL_PERMISSIONS, can, PERMISSIONS, permissionsFor, ROLE_PERMISSIONS } from '../_shared/admin/permissions.ts';
import { ACTIONS } from './actions.ts';
import { likeTerm, maskEmail, maskPhone } from './core.ts';

// RFC 6238 appendix B, SHA-1 secret "12345678901234567890".
const RFC_SECRET = base32Encode(new TextEncoder().encode('12345678901234567890'));

Deno.test('base32 matches the RFC 4648 encoding and round-trips', () => {
  assertEquals(RFC_SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  const bytes = randomBytes(20);
  assertEquals([...base32Decode(base32Encode(bytes))], [...bytes]);
  assertEquals(generateTotpSecret().length, 32);
});

Deno.test('TOTP codes match RFC 6238 test vectors', async () => {
  assertEquals(await totpCode(RFC_SECRET, Math.floor(59 / 30)), '287082');
  assertEquals(await totpCode(RFC_SECRET, Math.floor(1111111109 / 30)), '081804');
  assertEquals(await totpCode(RFC_SECRET, Math.floor(1234567890 / 30)), '005924');
  assertEquals(await totpCode(RFC_SECRET, Math.floor(2000000000 / 30)), '279037');
});

Deno.test('TOTP accepts ±1 step, refuses replays and junk', async () => {
  const now = 1234567890_000;
  const step = Math.floor(now / 30_000);
  const code = await totpCode(RFC_SECRET, step);
  assertEquals(await verifyTotp(RFC_SECRET, code, now, 0), step);
  assertEquals(await verifyTotp(RFC_SECRET, code, now + 30_000, 0), step, 'previous step still accepted');
  assertEquals(await verifyTotp(RFC_SECRET, code, now + 90_000, 0), null, 'too old');
  assertEquals(await verifyTotp(RFC_SECRET, code, now, step), null, 'same step cannot be used twice');
  assertEquals(await verifyTotp(RFC_SECRET, '12345', now, 0), null);
  assertEquals(await verifyTotp(RFC_SECRET, 'abcdef', now, 0), null);
  assert(otpauthUri(RFC_SECRET, 'a@b.c').startsWith('otpauth://totp/Nexora%20Admin%3Aa%40b.c?secret=GEZD'));
});

Deno.test('passwords: PBKDF2 hash verifies, wrong password and junk fail', async () => {
  const h = await hashPassword('Correct-Horse-9-battery');
  assert(h.startsWith('pbkdf2-sha256$600000$'));
  assertFalse(needsRehash(h));
  assert(await verifyPassword('Correct-Horse-9-battery', h));
  assertFalse(await verifyPassword('correct-horse-9-battery', h));
  assertFalse(await verifyPassword('anything', null));
  assertFalse(await verifyPassword('anything', 'sha256$abc'));
  assertFalse(await verifyPassword('x', 'pbkdf2-sha256$10$AAAA$AAAA'), 'iteration count below the floor is refused');
  assert(needsRehash('pbkdf2-sha256$310000$a$b'));
  // Same password, different salt.
  const h2 = await hashPassword('Correct-Horse-9-battery');
  assert(h !== h2);
});

Deno.test('password policy', () => {
  assert(passwordProblem('short1A!'));
  assert(passwordProblem('alllowercaseletters'));
  assert(passwordProblem('MyPassword-2026!'), 'common word');
  assert(passwordProblem('Ramesh-Strong-77', 'ramesh@nexora.app'), 'contains email name');
  assert(passwordProblem('Aaaaa-bbbbbbb-1'), 'repeated characters');
  assertEquals(passwordProblem('Tidal-Lantern-42', 'ops@nexora.app'), null);
});

Deno.test('secrets: AES-GCM round-trip; wrong key or tampering fails', async () => {
  const key = toB64(randomBytes(32));
  const other = toB64(randomBytes(32));
  const blob = await encryptSecret('JBSWY3DPEHPK3PXP', key);
  assert(blob.startsWith('v1.'));
  assertEquals(await decryptSecret(blob, key), 'JBSWY3DPEHPK3PXP');
  await assertRejects(() => decryptSecret(blob, other));
  const [v, iv, ct] = blob.split('.');
  const flipped = ct.slice(0, -2) + (ct.at(-2) === 'A' ? 'B' : 'A') + ct.at(-1);
  await assertRejects(() => decryptSecret(`${v}.${iv}.${flipped}`, key));
  await assertRejects(() => encryptSecret('x', toB64(randomBytes(16))), Error, '32 bytes');
});

Deno.test('tokens are 256-bit and URL-safe', () => {
  const t = randomToken();
  assertEquals(t.length, 43);
  assert(/^[A-Za-z0-9_-]+$/.test(t));
  assert(randomToken() !== t);
});

Deno.test('role matrix matches the specification', () => {
  assertEquals(permissionsFor('super_admin').sort(), [...ALL_PERMISSIONS].sort());
  assertEquals(permissionsFor('nobody'), []);

  // Admin: users, features, analytics, notifications — not admins, audit, or system settings.
  for (const p of ['users.manage', 'features.manage', 'analytics.view', 'notifications.send'] as const) assert(can('admin', p), p);
  for (const p of ['admins.manage', 'audit.view', 'settings.manage', 'support.diagnostics'] as const) assertFalse(can('admin', p), p);

  // Support Admin: account status and tickets, never per-user record counts without a grant.
  for (const p of ['users.view', 'support.manage', 'users.login_history'] as const) assert(can('support_admin', p), p);
  for (const p of ['users.activity', 'users.manage', 'users.delete', 'analytics.view', 'notifications.send', 'features.manage'] as const)
    assertFalse(can('support_admin', p), p);

  // Content Admin: templates, categories, content — not users or sending.
  for (const p of ['notifications.templates', 'categories.manage', 'content.manage'] as const) assert(can('content_admin', p), p);
  for (const p of ['users.view', 'notifications.send', 'features.manage', 'settings.view'] as const) assertFalse(can('content_admin', p), p);

  for (const role of ADMIN_ROLES) for (const p of ROLE_PERMISSIONS[role]) assert(p in PERMISSIONS, `${role}: ${p}`);
});

Deno.test('every action declares valid access; nothing that changes data is open to any session', () => {
  const publicActions = Object.entries(ACTIONS).filter(([, a]) => a.access === 'public').map(([n]) => n).sort();
  assertEquals(publicActions, ['auth.login', 'auth.setup_complete', 'auth.setup_info', 'auth.verify']);

  const sessionOnly = Object.entries(ACTIONS).filter(([, a]) => a.access === 'session').map(([n]) => n).sort();
  assertEquals(sessionOnly, ['admins.directory', 'auth.change_password', 'auth.logout', 'auth.me', 'auth.revoke_session', 'auth.sessions']);

  for (const [name, a] of Object.entries(ACTIONS)) {
    assert(a.access === 'public' || a.access === 'session' || a.access in PERMISSIONS, `${name} has unknown access ${a.access}`);
  }
  // Spot-check sensitive actions.
  assertEquals(ACTIONS['admins.update'].access, 'admins.manage');
  assertEquals(ACTIONS['users.set_status'].access, 'users.manage');
  assertEquals(ACTIONS['deletion.execute'].access, 'users.delete');
  assertEquals(ACTIONS['notifications.send'].access, 'notifications.send');
  assertEquals(ACTIONS['settings.update'].access, 'settings.manage');
  assertEquals(ACTIONS['audit.search'].access, 'audit.view');
  assertEquals(ACTIONS['templates.create'].access, 'notifications.templates');
});

Deno.test('action schemas reject bad input', () => {
  assertFalse(ACTIONS['users.set_status'].schema.safeParse({ id: 'not-a-uuid', status: 'blocked' }).success);
  assertFalse(ACTIONS['users.set_status'].schema.safeParse({ id: crypto.randomUUID(), status: 'deleted' }).success);
  assertFalse(ACTIONS['features.update'].schema.safeParse({ key: 'money', patch: {} }).success, 'empty patch');
  assertFalse(ACTIONS['features.update'].schema.safeParse({ key: 'money', patch: { min_app_version: '1.2' } }).success);
  assert(ACTIONS['features.update'].schema.safeParse({ key: 'money', patch: { enabled: false } }).success);
  assertFalse(ACTIONS['notifications.send'].schema.safeParse({ kind: 'announcement', title: 'Hi', body: '', audience: { type: 'all' }, expected_recipients: 0 }).success);
  assertFalse(ACTIONS['notifications.send'].schema.safeParse({ kind: 'announcement', title: 'Hi', body: '', link: 'https://evil.example', audience: { type: 'all' }, expected_recipients: 3 }).success, 'external links refused');
  assertFalse(ACTIONS['admins.invite'].schema.safeParse({ email: 'x@y.z', full_name: 'X', role: 'owner' }).success);
  assertFalse(ACTIONS['auth.verify'].schema.safeParse({ challenge: 'x'.repeat(43), code: '12ab56' }).success);
});

Deno.test('helpers: like escaping and masking', () => {
  assertEquals(likeTerm('50%_off'), '%50\\%\\_off%');
  assertEquals(likeTerm('a,b(c)'), '%a b c %');
  assertEquals(maskEmail('ramesh@gmail.com'), 'ra***@g***');
  assertEquals(maskPhone('919876543210'), '+** *** ***10');
});
