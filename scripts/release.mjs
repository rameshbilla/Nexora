// Publishes a new app version to every user.
//
//   npm run release -- 0.2.0 release-notes/0.2.0.md            (optional update)
//   npm run release -- 0.2.0 release-notes/0.2.0.md --required (older versions must update)
//
// 1. Sets the version in package.json and src/environments/*.ts (android/app/build.gradle reads
//    package.json for versionName / versionCode).
// 2. Builds the signed release APK (staging configuration = the live Supabase project).
// 3. Uploads it to the public `app-releases` storage bucket.
// 4. Calls publish_app_release(): saves the release notes, moves latest_app_version (and
//    min_app_version with --required) and puts "Update available" in every user's notification
//    bell. Apps on an older version then show the "What's new" popup with an Update button.
//
// Release notes: one change per line ("- New: ..."), written for users.
// Needs JAVA_HOME (Android Studio's jbr is used when it is not set) and the Supabase CLI login
// (for the service-role key), or SUPABASE_SERVICE_ROLE_KEY in the environment.
import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const args = process.argv.slice(2);
const required = args.includes('--required');
const [version, notesFile] = args.filter((a) => !a.startsWith('--'));
const fail = (msg) => {
  console.error(`release: ${msg}`);
  process.exit(1);
};

if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) fail('usage: npm run release -- <MAJOR.MINOR.PATCH> <notes-file> [--required]');
if (!notesFile || !existsSync(join(root, notesFile))) fail(`release notes file not found: ${notesFile}`);
const notes = readFileSync(join(root, notesFile), 'utf8').trim();
if (!notes) fail('release notes are empty');
if (notes.length > 4000) fail('release notes are longer than 4000 characters');

const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const parts = (v) => v.split('.').map(Number);
const newer = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};
if (!newer(version, pkg.version)) fail(`version ${version} must be newer than the current ${pkg.version}`);

// 1. Version -------------------------------------------------------------------------------
pkg.version = version;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
for (const env of ['environment.ts', 'environment.prod.ts', 'environment.staging.ts']) {
  const p = join(root, 'src', 'environments', env);
  const src = readFileSync(p, 'utf8');
  const out = src.replace(/appVersion:\s*'[^']*'/, `appVersion: '${version}'`);
  if (out === src && !src.includes(`appVersion: '${version}'`)) fail(`appVersion not found in ${env}`);
  writeFileSync(p, out);
}
console.log(`release: version ${version}`);

// 2. Build ---------------------------------------------------------------------------------
const win = process.platform === 'win32';
const env = { ...process.env };
if (!env.JAVA_HOME) {
  const jbr = win ? 'C:\\Program Files\\Android\\Android Studio\\jbr' : '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
  if (existsSync(jbr)) env.JAVA_HOME = jbr;
}
const run = (cmd) => {
  console.log(`release: ${cmd}`);
  const r = spawnSync(cmd, { cwd: root, stdio: 'inherit', shell: true, env });
  if (r.status !== 0) fail(`failed: ${cmd}`);
};
run('npx ng build --configuration staging');
run('npx cap sync android');
run('node scripts/gradle.mjs assembleSmsEnabledRelease');

const apk = join(root, 'android', 'app', 'build', 'outputs', 'apk', 'smsEnabled', 'release', 'app-smsEnabled-release.apk');
const size = statSync(apk).size;
if (size > 50 * 1024 * 1024) fail(`APK is ${(size / 1048576).toFixed(1)} MB; the storage limit is 50 MB`);
console.log(`release: APK ${(size / 1048576).toFixed(1)} MB`);

// 3. Upload --------------------------------------------------------------------------------
const stagingEnv = readFileSync(join(root, 'src', 'environments', 'environment.staging.ts'), 'utf8');
const url = /supabaseUrl:\s*'([^']+)'/.exec(stagingEnv)?.[1];
if (!url) fail('supabaseUrl not found in environment.staging.ts');
const ref = new URL(url).hostname.split('.')[0];
let key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!key) {
  const out = execSync(`npx -y supabase@3.5.0 projects api-keys --project-ref ${ref} -o json`, { cwd: root, env, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  key = JSON.parse(out).find((k) => k.name === 'service_role')?.api_key;
}
if (!key) fail('could not get the service-role key (log in with `npx supabase login` or set SUPABASE_SERVICE_ROLE_KEY)');
const auth = { apikey: key, Authorization: `Bearer ${key}` };

const objectPath = `nexora-${version}.apk`;
const up = await fetch(`${url}/storage/v1/object/app-releases/${objectPath}`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/vnd.android.package-archive', 'x-upsert': 'true' },
  body: readFileSync(apk),
});
if (!up.ok) fail(`upload failed: ${up.status} ${await up.text()}`);
const apkUrl = `${url}/storage/v1/object/public/app-releases/${objectPath}`;
console.log(`release: uploaded ${apkUrl}`);

// 4. Publish -------------------------------------------------------------------------------
const pub = await fetch(`${url}/rest/v1/rpc/publish_app_release`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_version: version, p_notes: notes, p_apk_url: apkUrl, p_mandatory: required }),
});
if (!pub.ok) fail(`publish failed: ${pub.status} ${await pub.text()}`);
const result = await pub.json();
console.log(`release: published ${version}${required ? ' (required)' : ''}; ${result.notified} users notified.`);

// 5. Clean up ------------------------------------------------------------------------------
// The free storage plan holds 1 GB and every APK is ~40 MB: keep only the newest KEEP builds.
// Old release notes stay in app_releases; the app always downloads the latest APK.
const KEEP = 2;
const listed = await fetch(`${url}/storage/v1/object/list/app-releases`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({ prefix: '', limit: 1000 }),
});
if (!listed.ok) {
  console.warn(`release: could not list old APKs (${listed.status}); nothing removed`);
} else {
  const apks = (await listed.json())
    .map((o) => ({ name: o.name, v: /^nexora-(\d+\.\d+\.\d+)\.apk$/.exec(o.name)?.[1] }))
    .filter((o) => o.v)
    .sort((a, b) => (newer(a.v, b.v) ? -1 : newer(b.v, a.v) ? 1 : 0));
  const old = apks.slice(KEEP).map((o) => o.name);
  if (old.length) {
    const del = await fetch(`${url}/storage/v1/object/app-releases`, {
      method: 'DELETE',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: old }),
    });
    console.log(del.ok ? `release: removed old APKs: ${old.join(', ')}` : `release: could not remove old APKs (${del.status})`);
  }
}
