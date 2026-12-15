# Nexora Admin Console

A separate, web-only console for running Nexora: users, roles, features, categories,
notifications, content, support, analytics and an audit trail. It is **not** part of the Android
app. It builds to `dist/admin` and is hosted on its own domain.

Contents: [Architecture](#1-architecture) · [Database changes](#2-database-changes) ·
[API](#3-api) · [Roles and permissions](#4-roles-and-permissions) · [Security](#5-security) ·
[Financial data privacy](#6-financial-data-privacy) · [Testing](#7-testing) ·
[Deployment](#8-deployment) · [Mobile app integration](#9-mobile-app-integration) ·
[Operations](#10-operations)

---

## 1. Architecture

### What existed

| Piece | Finding | Decision |
|---|---|---|
| Backend | Supabase: Postgres with RLS, Auth, Storage, Edge Functions (Deno) and pg_cron. | **Reused.** No second backend. |
| Mobile data | Online-first through `SupabaseGateway`, with an encrypted SQLite cache and an offline outbox. All modules (money, chits, lending, bank interest, calendar, notes…) live in Postgres. | The console reads **metadata and counts** from Postgres. It never touches the phone's SQLite cache. |
| User auth | Supabase Auth (email, mobile OTP, Google), with `auth_events` recording sign-ins. | Reused for login history. Blocking uses Supabase Auth bans. |
| Old admin | `/admin` screen **inside the APK**. One username and password from env vars, **unsalted SHA-256**, HMAC token, no roles, no 2FA, no audit. | Removed from the app; see [§9](#9-mobile-app-integration). |

### What was added

```
 Browser (admin.nexora.app)                     Supabase project (existing)
 ┌─────────────────────────────┐   HTTPS POST   ┌───────────────────────────────────────────┐
 │ projects/admin (Angular 22) │ ─────────────▶ │ Edge Function  admin-api  (verify_jwt off)│
 │  · own login + TOTP         │ x-admin-token  │  · CORS allow-list, origin check          │
 │  · role-aware UI            │                │  · session check (idle + absolute expiry) │
 │  · no secrets, no DB access │                │  · permission check for EVERY action      │
 └─────────────────────────────┘                │  · Zod validation, rate limits            │
                                                │        │ service role                     │
 Android app (reads config)                     │        ▼                                  │
 ┌─────────────────────────────┐   anon/user    │ Postgres                                  │
 │ Angular + Capacitor          │ ─── JWT ─────▶ │  · admin_* tables: no app-user access     │
 │ SupabaseGateway + SQLite     │               │  · admin_mutate(): change + audit, 1 txn  │
 └─────────────────────────────┘                │  · admin_audit_logs: append-only, chained │
                                                │  · user tables: RLS unchanged             │
                                                └───────────────────────────────────────────┘
```

Key choices:

- **Admins are not Supabase Auth users.** They live in `admin_accounts`, so they never appear in
  user counts, can never sign in to the app, and an app account can never be promoted to admin.
- **One write path.** Every admin change goes through the SQL function `admin_mutate`. It changes
  the row and writes the audit record (before and after) in the same transaction, so no change can
  happen without its audit record.
- **The role matrix is one file:** `supabase/functions/_shared/admin/permissions.ts`. The server
  enforces it. The console imports the same file only to hide buttons.
- **Separate Angular project** in the same workspace (`angular.json` → `admin`). It shares the
  Nexora design tokens (`src/theme/_tokens.scss`) but not the mobile app's code, Ionic or bundle.

### Source map

| Path | What it is |
|---|---|
| `supabase/migrations/20261216000025_admin_console.sql` | All database changes (additive) |
| `supabase/functions/admin-api/` | Admin API: `index.ts` (router), `core.ts`, `auth.ts`, `admins.ts`, `users.ts`, `config.ts`, `notifications.ts`, `support.ts`, `insights.ts` |
| `supabase/functions/_shared/admin/` | `crypto.ts` (PBKDF2, TOTP, AES-GCM), `permissions.ts` (role matrix) |
| `supabase/functions/_shared/account-deletion.ts` | Deletion steps, shared by the app's self-service deletion and admin-approved deletion |
| `projects/admin/` | The console: `core/` (API, session, guards, dev mock), `layout/`, `pages/`, `shared/` (charts, dialogs) |
| `supabase/tests/admin_console.test.sql` | pgTAP tests |
| `supabase/functions/admin-api/admin.test.ts` | Deno tests |

---

## 2. Database changes

Migration `20261216000025_admin_console.sql` is **additive only**. The single change to an
existing table is a new nullable column, `notifications.broadcast_id`, which the app ignores.
Two follow-ups, found by the database tests:

- `20261216000026_admin_redact_fix.sql`: `admin_redact` failed on JSON `null`, which broke every admin *create*.
- `20261216000027_view_grants.sql`: restores `SELECT` for signed-in users on `v_bill_status`,
  `v_countable_transactions` and `v_monthly_summary` (lost on the hosted project outside migrations), which four
  AI-assistant tools need. The views are `security_invoker`, so row level security still applies.

### New tables

| Table | Purpose | Who can access |
|---|---|---|
| `admin_accounts` | Admin identity, role, status, PBKDF2 hash, encrypted TOTP secret, lockout | service role only |
| `admin_sessions` | SHA-256 of session tokens, stage (`mfa` / `active`), expiry, IP, user agent | service role only |
| `admin_tokens` | One-time invite and reset links (hashed) | service role only |
| `admin_audit_logs` | Append-only, hash-chained audit trail | **nobody directly**; write and read through security-definer functions |
| `app_features` | Feature on/off, plans, maintenance, minimum app version (16 modules seeded) | service role; app reads via `get_app_config()` |
| `app_settings` | System settings (maintenance mode, min/latest version, session limits…) | service role; public ones via `get_app_config()` |
| `default_categories` | Defaults for income, expense, chit, lending, borrowing, bank account, calendar event | service role; app via `get_app_config()` |
| `app_content` | FAQs, help articles, banners, policies | service role; published ones via `get_app_config()` |
| `admin_notification_templates`, `admin_broadcasts` | Templates and send history | service role only |
| `user_account_status` | active / deactivated / blocked, with reason and who changed it | service role only |
| `user_devices`, `user_activity_days` | App version, OS, model; activity days for DAU/MAU | written by the app via `app_heartbeat()`; read by service role |
| `user_dashboard_prefs` | A user's hidden and reordered dashboard features | the user's own row (RLS) |
| `support_tickets`, `support_ticket_events` | Tickets and resolution history | users: their own tickets and non-internal events; staff via the API |
| `support_access_grants` | A user's time-limited (≤ 7 days) permission for support diagnostics | the user's own rows (RLS) |
| `account_deletion_requests` | Review workflow, keeping a pseudonymous subject hash | users: insert and read their own; staff via the API |

### Functions

| Function | Caller | Purpose |
|---|---|---|
| `admin_mutate(op, table, key, row, audit)` | service role | Allow-listed insert / update / upsert / delete **plus** its audit record, atomically. Secret columns are stripped from the audit. |
| `admin_audit_write`, `admin_audit_search`, `admin_audit_verify` | service role | Append, search and verify the hash chain |
| `admin_dashboard`, `admin_analytics(from, to)`, `admin_system_health` | service role | Aggregates only |
| `admin_users_page`, `admin_user_detail`, `admin_login_history` | service role | User metadata; counts only when asked |
| `admin_audience`, `admin_audience_count`, `admin_send_broadcast`, `admin_broadcast_history` | service role | Notification audiences and atomic send |
| `admin_retention` | pg_cron (`nexora-admin-retention`, 02:30 IST) | Expired sessions and links, old device rows (1 year) and activity days (400 days), audit rows over 2 years |
| `admin_bootstrap_invite(email, name)` | **SQL editor only** (not even service role) | Creates the first Super Admin invite; refuses if an active Super Admin exists |
| `get_app_config()` | anon, authenticated | Feature flags, public settings, categories, content for the app |
| `app_heartbeat(install_id, platform, os, model, version)` | authenticated | Device and activity reporting for the app |

### How existing data is protected

- **Disabling a feature** only flips `app_features.enabled`. No user row is touched.
- **Default categories:** income and expense defaults are mirrored into the *built-in* rows of
  `transaction_categories` (`user_id is null`), which the app already shows. The mirror trigger
  only ever updates rows `where user_id is null`, so **user-created categories cannot be reached**.
  There is no delete: deactivating keeps the built-in row, so no transaction loses its category.
- **Blocking or deactivating** a user bans them in Supabase Auth. Nothing is deleted, and data
  already on their phone stays available offline.

---

## 3. API

One endpoint: `POST https://<project>.supabase.co/functions/v1/admin-api`

```http
Content-Type: application/json
apikey: <publishable key>
x-admin-token: <session token>          (omitted for public actions)

{ "action": "users.set_status", "data": { "id": "…", "status": "blocked", "reason": "…" } }
```

Response: `{ "data": … }` or `{ "error": { "code", "message" } }`. Status codes: 400 validation,
401 not signed in / expired, 413 body over 64 KB, 403 role not allowed (also audited as `auth.forbidden`), 404, 409
conflict, 429 rate limited.

| Action | Access | Notes |
|---|---|---|
| `auth.login` | public | → `{ challenge }`. Rate limit: 10 / 15 min per IP and per email. 5 wrong passwords → 15 min lock. One generic error message for every failure. |
| `auth.verify` | public | `{ challenge, code }` → `{ token, expires_at, idle_minutes, admin }`. 5 attempts per challenge; each TOTP step works once. |
| `auth.setup_info`, `auth.setup_complete` | public (link token) | Invite or reset: set the password and enrol TOTP in one step |
| `auth.me`, `auth.logout`, `auth.sessions`, `auth.revoke_session`, `auth.change_password` | any session | Change password needs the current password and a TOTP code; other sessions are revoked |
| `admins.list / invite / update / reset_access / revoke_sessions / unlock` | `admins.manage` | Cannot change your own role or status; at least one active Super Admin is always kept |
| `admins.directory` | any session | Names and roles only (for assignment and filters) |
| `roles.matrix` | `roles.view` | |
| `dashboard.get`, `health.get` | `dashboard.view` | Support and deletion tiles are removed for roles without those permissions |
| `analytics.get` | `analytics.view` | Range capped at 366 days |
| `users.list`, `users.get` | `users.view` | `get` adds counts for `users.activity`, or for `support.diagnostics` while the user's grant is active (audited) |
| `users.login_history` | `users.login_history` | |
| `users.set_status`, `users.set_plan` | `users.manage` | A reason is required to block or deactivate |
| `deletion.list` | `deletion.view` | |
| `deletion.create / decide / execute` | `users.delete` | Execute requires an approved request and typing the account's email, mobile or id |
| `features.list` / `features.update` | `features.view` / `features.manage` | |
| `categories.*` | `categories.manage` | No delete, only deactivate |
| `content.*` | `content.manage` | Published items must be archived before deletion |
| `templates.list` / `templates.*` | `notifications.view` / `notifications.templates` | |
| `notifications.preview`, `notifications.send` | `notifications.send` | Send must repeat the previewed count; 10 sends per hour per admin |
| `notifications.history` | `notifications.view` | Includes how many recipients opened each message |
| `support.list / get` | `support.view` | |
| `support.create / update / comment` | `support.manage` | Resolving or closing needs a resolution note; internal notes are hidden from the user |
| `audit.search`, `audit.verify` | `audit.view` | |
| `settings.list` / `settings.update` | `settings.view` / `settings.manage` | Each key has its own schema; unknown keys are refused |

---

## 4. Roles and permissions

Enforced server-side in `admin-api/index.ts` before any input is parsed. The table below is
generated from `_shared/admin/permissions.ts`, which the console's *Roles & permissions* page also
renders.

| Permission | Super Admin | Admin | Support Admin | Content Admin |
|---|:-:|:-:|:-:|:-:|
| View the dashboard and system health | ✓ | ✓ | ✓ | ✓ |
| View registered users and account status | ✓ | ✓ | ✓ | |
| View per-module record counts for a user | ✓ | ✓ | with user grant | |
| Activate, deactivate, block, unblock; change plan | ✓ | ✓ | | |
| View sign-in history | ✓ | ✓ | ✓ | |
| View devices and app versions | ✓ | ✓ | ✓ | |
| View deletion requests | ✓ | ✓ | ✓ | |
| Review and carry out deletion requests | ✓ | ✓ | | |
| Manage administrators | ✓ | | | |
| View the role matrix | ✓ | ✓ | | |
| View features | ✓ | ✓ | | ✓ |
| Manage features | ✓ | ✓ | | |
| Manage default categories | ✓ | | | ✓ |
| Manage informational content | ✓ | | | ✓ |
| View notification history | ✓ | ✓ | | ✓ |
| Manage notification templates | ✓ | ✓ | | ✓ |
| Send notifications | ✓ | ✓ | | |
| View analytics | ✓ | ✓ | | |
| View and manage support tickets | ✓ | ✓ | ✓ | |
| Support diagnostics (needs user grant) | ✓ | | ✓ | |
| View and verify the audit log | ✓ | | | |
| View system settings | ✓ | ✓ | | |
| Change system settings and app configuration | ✓ | | | |

"User role management" for app users means their **plan** (Free / Premium), which drives feature
availability. Admin roles are managed on the Administrators page.

---

## 5. Security

| Requirement | Implementation |
|---|---|
| Separate admin authentication | Own `admin_accounts` table and `admin-api` function. App accounts cannot sign in. |
| Password hashing | PBKDF2-HMAC-SHA256, 600,000 iterations, 16-byte salt per password, constant-time compare. Hashes are upgraded on sign-in if the iteration count rises. Policy: 12+ characters, 3 character classes, no common words, no email name. |
| Two-factor authentication | **Mandatory TOTP** (RFC 6238), enrolled when the invite is accepted. Secrets are AES-256-GCM encrypted with `ADMIN_ENCRYPTION_KEY`. ±1 step; each step is accepted once (replay protection). |
| RBAC and backend authorization | Every action declares a permission; the router checks it for every request. A test fails if any data-changing action is reachable without a named permission. |
| Session management | 256-bit random bearer token; only its SHA-256 is stored. A **new** token is issued after 2FA (no fixation). Idle timeout 30 min and absolute 12 h (configurable). Revoked on logout, password change, role change, disable or reset. The console also signs out an idle tab. |
| Login monitoring | `auth.login_failed`, `auth.mfa_failed`, `auth.account_locked`, `auth.login_rate_limited`, `auth.forbidden` audit entries; failed admin sign-ins appear on the dashboard. |
| Rate limiting | Sign-in 10 / 15 min per IP and per email. Setup links 30 / 15 min per IP. API 300 / min per session. Notifications 10 / h per admin. Fails closed. |
| Secure password reset | A Super Admin issues a one-time, 24 h link. Issuing it **immediately disables** the old 2FA, so lost-device or compromise cases close at once. Following the link sets a new password **and** re-enrols 2FA. Tokens live in the URL fragment (`/setup#…`), which is never sent to servers or in `Referer`. |
| HTTPS | Supabase endpoints are HTTPS-only; the console's host sends HSTS (`projects/admin/public/_headers`). |
| Input validation | Zod schema per action (64 KB body cap); database CHECK constraints; an allow-list of tables and columns in `admin_mutate`; ILIKE escaping. |
| No hardcoded credentials | None in Angular or the APK. The first Super Admin is created with `admin_bootstrap_invite` from the SQL editor. The console holds only the public publishable key. |
| Secrets stay server-side | `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_ENCRYPTION_KEY` and `FCM_SERVICE_ACCOUNT` are function secrets only. |
| CORS and CSP | API answers only origins in `ADMIN_CONSOLE_ORIGINS` and rejects other browser origins. Console CSP: `script-src 'self'`, `connect-src` = the Supabase project only, `frame-ancestors 'none'`. |
| Audit protection | `admin_audit_logs` has no table privileges (not even for service role). Triggers block UPDATE, DELETE and TRUNCATE for everyone; only the retention job may remove rows older than 2 years. Each row's SHA-256 covers the previous row's hash ("Verify integrity" recomputes the chain). Password hashes, TOTP secrets and tokens are stripped before writing. |
| Fewer people with access | Nobody sets another admin's password. You cannot change your own role or status. The last Super Admin cannot be demoted or disabled. |

**Known limits**

- The session token is in `sessionStorage`, so an XSS bug in the console could read it. This is
  mitigated by the strict CSP (no inline or third-party script) and short lifetimes. An httpOnly
  cookie would require serving the API from the console's own domain (a reverse proxy).
- A blocked user's *current* access token stays valid until it expires (≤ 1 hour, `jwt_expiry`);
  sign-in and token refresh stop immediately.

---

## 6. Financial data privacy

- No admin function returns amounts, balances, interest, account numbers, message text, note text
  or transaction descriptions. The most any role sees is **record counts** per module (for
  example "212 transactions, 1 chit fund").
- Support Admins see even those counts only while the user has an **active support-access grant**
  (≤ 7 days, revocable, stored in `support_access_grants`). Each such view is audited as
  `user.diagnostics_view`.
- Analytics are aggregates of users and records. Feature usage counts users who *added records*,
  never values.
- Financial data stays where it was: Postgres protected by RLS and the phone's SQLCipher cache.
  Nothing new is copied out.

---

## 7. Testing

Run on 2026-12-15:

| Suite | Command | Result |
|---|---|---|
| Edge Function tests (Deno 2.9) | `deno test --allow-env --config supabase/functions/deno.json supabase/functions` | **21 passed** (11 new: RFC 6238 vectors, TOTP replay window, PBKDF2, AES-GCM tamper detection, password policy, role matrix vs spec, every action's access, schema rejection) |
| Edge Function type-check | `deno check admin-api/index.ts account-deletion/index.ts` | clean |
| Mobile unit tests | `npm test` (Nexora project) | **490 passed** (485 existing + 5 for the app-config rules) |
| Admin console unit tests | `npm run admin:test` | **11 passed** (formatting, route guards, role enforcement in the dev backend, audience-change refusal, last Super Admin) |
| Mobile production build | `npm run build` | succeeds; output still `www/` |
| Console production build | `npm run admin:build` | succeeds; 282 kB initial (75 kB gzipped); mock backend verified absent |
| Database tests (pgTAP), on the hosted project | each file run with `supabase db query --remote -f` inside a transaction that is always aborted (no Docker here) | **All pass: 116 checks.** admin_console 27, rls 20, notes 18, policies 8, trips 43. Nothing was kept: every run ended in an abort. |

**Deployed and checked on 2026-12-16:** migrations 0025–0027 applied; `admin-api` and `account-deletion`
deployed; public config, locked admin tables, origin check and sign-in rejection verified from outside.
**Not yet verified:** a full sign-in with a real admin account (needs the first invite), and the
console checked visually in a browser.

---

## 8. Deployment

### 8.1 Secrets (once per environment)

```bash
# 32 random bytes, base64. Keep a copy in your password manager: losing it disables every admin's 2FA.
openssl rand -base64 32
supabase secrets set ADMIN_ENCRYPTION_KEY='<that value>'
supabase secrets set ADMIN_CONSOLE_ORIGINS='https://admin.nexora.app'      # comma-separated, no trailing slash
```

(`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically. `FCM_SERVICE_ACCOUNT`,
if set, enables push for broadcasts.)

### 8.2 Database and function

```bash
supabase db push                         # applies 20261216000025_admin_console.sql
# --import-map is required: newer CLIs do not pick up supabase/functions/deno.json by themselves
supabase functions deploy admin-api account-deletion --import-map supabase/functions/deno.json
```

### 8.3 First Super Admin

In the Supabase **SQL editor** (not from any app):

```sql
select public.admin_bootstrap_invite('you@yourcompany.com', 'Your Name');
```

Open `https://admin.nexora.app/setup#<returned token>` within 24 hours. Add the key to an
authenticator app, choose a password, and enter a code. Invite everyone else from
**Administrators**. The function refuses to run again while an active Super Admin exists.

### 8.4 Host the console

**Live:** https://nexora-admin-console-cedb6.web.app (Firebase Hosting, project `nexora-admin-console`).
`firebase.json` carries the same security headers as `_headers`, the SPA fallback and long caching for
hashed files. To publish a new version:

```bash
npx firebase-tools deploy --only hosting:admin   # builds first (predeploy), then uploads dist/admin
```

The Supabase secret `ADMIN_CONSOLE_ORIGINS` lists this address (both `.web.app` and `.firebaseapp.com`),
`https://admin.nexora.app` and `http://localhost:4300`. Add any new domain there, or the API refuses it.

Other static hosts work the same way:

```bash
npm run admin:build        # → dist/admin
```

Deploy `dist/admin` to any static host on its own subdomain (Cloudflare Pages, Netlify, S3 +
CloudFront, nginx):

- **SPA fallback:** serve `index.html` for unknown paths (`_redirects` is included).
- **Headers:** `_headers` is included for Cloudflare Pages and Netlify. For nginx, copy its values
  (`add_header Content-Security-Policy …` and so on). If the Supabase project URL changes, update
  `connect-src` there and `apiUrl` in `projects/admin/src/environments/environment.prod.ts`.
- Optionally put the console behind an IP allow-list, VPN or Cloudflare Access for an extra layer.

### 8.5 Local development

```bash
npm run admin:start        # http://localhost:4300, in-memory mock data, no backend needed
```

Sign in as `super@`, `admin@`, `support@` or `content@nexora.test` with any password and code
`123456` to try each role. To use a local Supabase instead, set `mockApi: false` in
`projects/admin/src/environments/environment.ts`, then run `supabase start`,
`supabase functions serve`, and set `ADMIN_CONSOLE_ORIGINS=http://localhost:4300`.

---

## 9. Mobile app integration

The app reads the console's settings through `AppConfigService`
(`src/app/core/config/`). It **fails open**: until the server has answered once, or while
offline, every feature stays available and the app works exactly as before. The last answer is
cached on the phone.

| Console setting | In the app | Where |
|---|---|---|
| Feature off, maintenance, plan, minimum version per feature | `featureGuard` sends the screen to `/unavailable`, which explains why and says the data is safe. Home shortcuts to switched-off features are hidden. | `core/config/feature.guard.ts`, `features/unavailable/` |
| Whole-app maintenance, minimum and latest app version | A dismissible maintenance or update strip; a full-screen *Update required* below the minimum version. | `shared/ui/app-notice.component.ts` |
| Device and app-version statistics, DAU/MAU | `app_heartbeat` once a day per run (start-up and resume). The install id is random, not a hardware id. | `AppConfigService.heartbeat` |
| User dashboard customisation | *Profile → Customise Home* (or *Customise shortcuts* on Home): show, hide and reorder shortcuts. Saved on the phone at once and on the server with `save_dashboard_prefs` (queued offline). | `features/settings/dashboard-prefs.page.ts` |
| Support tickets | *Help & Support → Contact support*: new request, list, conversation and replies. Staff-only notes are never sent to the app (RLS). | `features/settings/support*.ts` |
| Support access grant | On the same screen: allow diagnostics for 24 hours or 3 days, or withdraw at once. | `SupportService` |
| Support email | Help shows the address set in the console. | `help.page.ts` |
| Announcements | Already live: broadcasts land in the existing `notifications` inbox. | — |

**Retired:** the old in-app admin screen (`/admin`, single shared password, unsalted SHA-256)
and its *Admin login* link were removed from the app. The old `admin` Edge Function is still in
`supabase/functions/admin` and may still be deployed: once the console is live, run
`supabase functions delete admin`, unset `ADMIN_USERNAME` / `ADMIN_PASSWORD_SHA256`, and delete
the folder.

**Deliberately not changed**

- *Account deletion* stays immediate in the app (the user's right; Google Play requires it).
  Admin-reviewed deletion is for requests that arrive by email, web or support.
- *Default categories* for chit, lending, borrowing, bank account and calendar event are stored and
  returned by `get_app_config()`, but those screens still use their built-in lists. Income and
  expense defaults are live, because they are mirrored into the categories the app already reads.

---

## 10. Operations

- **Lost authenticator:** another Super Admin uses *Reset access*. If the only Super Admin is
  locked out, an operator with SQL-editor access disables that account and runs
  `admin_bootstrap_invite` again (the function refuses while an active Super Admin exists).
- **Rotating `ADMIN_ENCRYPTION_KEY`** invalidates every enrolled TOTP secret. Issue reset links to
  all admins afterwards.
- **Audit integrity:** run *Audit log → Verify integrity* periodically. A break means a row was
  altered outside the database's own controls (for example by someone with superuser access).
- **Retention:** sessions and links are deleted 30 days after expiry; device rows after 1 year,
  activity days after 400 days; audit rows and closed deletion requests after 2 years.
