# Nexora

**Your Life. Your Money. One Place.** An Android app that brings bank alerts, bills, insurance,
loans, subscriptions, OTPs and reminders together, with an AI assistant that answers from your own data.

Stack: Angular 22 · Ionic 9 · Capacitor 8 · Kotlin plugins · Supabase (Postgres + RLS, Auth, Storage,
Edge Functions, Realtime, pg_cron) · Anthropic Claude (server-side only).

---

## Run it now (no backend needed)

```bash
npm install
npm start            # http://localhost:4200
```

Development builds use **synthetic sample data** (`src/app/core/data/dev/`). Sign in with any email
and any 8+ character password. Staging and production builds swap these files out at build time,
and CI fails if sample data ever reaches a production bundle.

## Commands

| Task | Command |
|---|---|
| Dev server (sample data) | `npm start` |
| Unit tests (Vitest) | `npm test` |
| Production web build | `npm run build` → `www/` |
| Staging build | `npm run build:staging` |
| Sync into Android | `npm run cap:sync` |
| Open Android Studio | `npm run cap:open` |
| Run on a device | `npm run android:run` |
| Play release bundle | `cd android && ./gradlew bundlePlayRelease` |
| Database + RLS tests | `supabase start && supabase test db` |
| Edge Function tests | `deno test --allow-env --config supabase/functions/deno.json supabase/functions` |

Requirements: Node 22+, Java 21 and Android Studio (SDK 36) for Android, Supabase CLI + Docker for the
database, Deno 2 for function tests.

## Environment setup

### 1. Supabase projects

Create three projects: `nexora-dev`, `nexora-staging`, `nexora-prod` (Mumbai region for prod).

```bash
supabase link --project-ref <ref>
supabase db push                       # applies supabase/migrations
psql "$DB_URL" -f supabase/seed.sql    # reference data (categories, AI task config)
```

Store the values pg_cron needs to call Edge Functions (once per project, in the SQL editor):

```sql
select vault.create_secret('https://<ref>.supabase.co', 'project_url');
select vault.create_secret('<service-role-key>', 'service_role_key');
```

### 2. App config

Put each project's **public** URL and anon key in `src/environments/environment.staging.ts` and
`environment.prod.ts`. The anon key is safe in the app because every table is protected by RLS.
Never put a service-role key, Claude key or OAuth secret in the app.

### 3. Edge Function secrets

```bash
cp supabase/functions/.env.example supabase/functions/.env   # fill in
supabase secrets set --env-file supabase/functions/.env
supabase functions deploy --import-map supabase/functions/deno.json
```

### 4. Auth

In the Supabase dashboard: enable email confirmations, add redirect URL
`app.nexora.android://auth/callback`, and enable Google (web client id + secret) for Google sign-in.

### 5. Email providers

- **Outlook**: register an app in Microsoft Entra (personal + work accounts), add delegated
  `Mail.Read`, `offline_access`, `User.Read`; redirect URI `https://<ref>.supabase.co/functions/v1/oauth-callback`.
  Complete publisher verification before launch.
- **Gmail**: create an OAuth web client with the same redirect URI and the `gmail.readonly` scope.
  This is a **restricted scope**: until Google verification and a CASA security assessment pass,
  only up to 100 test users can connect.

### 6. Push notifications

Create a Firebase project, download `google-services.json` into `android/app/`, and set
`FCM_SERVICE_ACCOUNT` (see step 3).

## Project structure

```
src/app/
  core/        auth, data gateway (Supabase + dev mock), SQLite cache/outbox, native plugin wrappers,
               settings, consent, app lock, notifications, startup
  shared/      domain rules (money, bill status, payment matching, OTP, bank-alert parser, summaries,
               loans, reminders), models, UI components, pipes, validators
  features/    onboarding, auth, home, messages, finance, bills, policies, calendar, assistant,
               review, documents, profile, settings
src/theme/     design tokens from the mockups, Ionic variables, shared component styles, dark mode
supabase/
  migrations/  schema, RLS, SQL assistant tools, storage, cron jobs, token vault
  functions/   classify-message, extract-transaction, extract-bill, extract-policy, analyze-document,
               financial-assistant, email-connect, oauth-callback, email-sync, email-disconnect,
               notification-dispatch, data-export, account-deletion (+ _shared)
  tests/       pgTAP cross-user RLS tests
android/       Capacitor project; Kotlin plugins in app/src/main/java/app/nexora/android/plugins
docs/          permissions
```

## Rules the code enforces

- Claude is called only from Edge Functions; OTPs, PINs, CVVs and full account numbers are removed first.
- AI output is schema-constrained and re-validated; low-confidence results go to **Review**, never straight into totals.
- A bill is marked paid only after a confirmed payment. Auto-matching needs exact amount, provider and consumer number.
- The assistant's numbers come from SQL; replies mentioning figures not in the SQL result are discarded.
- OTPs are deleted after 48 hours; message previews follow the user's retention setting.
- Account deletion and data export are available in the app.
