# Nexora: Everyday Life Manager — assessment and roadmap

Status: 23 Dec 2026, app version 0.3.6. Phase 1 is being built on branch `ramesh`.

## 1. What Nexora is built on

| Area | What is there |
| --- | --- |
| App | Angular 22 (standalone components, signals, OnPush), Ionic 9, Capacitor 8, Android only so far |
| Data | Supabase Postgres is the source of truth. Every table has owner-only row-level security (RLS). |
| Offline | Each table is cached in an encrypted SQLCipher database on the phone (`LocalDbService`). Writes made offline go to an outbox and are replayed later. Screens open offline. |
| Secrets | Card PINs, bank account numbers and passwords live in the phone's secure store (`SecureStore`), never on the server |
| Admin | Separate admin console (`projects/admin`). Roles: super admin, admin, support admin, content admin. Admin writes go through `admin_mutate` with an append-only audit log, and user content is redacted by default. |
| Notifications | Local notifications (`ReminderSchedulerService`, with dedupe and quiet hours) plus FCM push for admin messages and app updates |
| Feature switches | `app_features` table and `featureGuard`. Admins can turn modules on or off. |
| Releases | `npm run release` uploads the APK and notifies users. In-app update screen. |

Note on "local-first": the brief asks for local-first storage with optional cloud backup. Nexora is
cloud-first with a full encrypted offline cache. Switching to local-only storage would be a major
architectural change (sync engine, conflict resolution, restore), so it is **not** part of these
phases unless you decide otherwise. Data export and account deletion already exist.

## 2. Features: what exists, what is missing

| Module in the brief | In Nexora today | Gap |
| --- | --- | --- |
| A. Daily dashboard | Greeting, balance, banks, income/expense, needs-attention, upcoming dues, My Quick Access; shortcuts can be hidden and reordered | Today's tasks; one Quick Add; hide/reorder whole Home sections |
| B. Daily tasks | — | **Whole module missing** |
| C. Calendar & events | Calendar, events with categories, yearly birthdays/anniversaries, recurrence, exceptions, status, reminders, history kept | Small: task due dates are not on the calendar (on purpose, so the calendar UI stays as it is) |
| D. Money manager | Income/expense/transfer, categories, payment accounts, budgets, monthly report, CSV/PDF export, SMS import | Budget alerts can be reviewed; mostly complete |
| E. Chit funds | Groups, instalments, schedule, history, reminders, reports | — |
| F. Lending | Lent/borrowed, interest methods, partial payments, rate changes, reminders, history | Quick Add shortcut to record a payment |
| G. Bank interest | Accounts, rates, daily/monthly/annual estimates, manual entries, history | — |
| H. Notes | Pinned, favourites, archive, trash, tags, folders, files, reminders | — |
| I. Smart Links | Built in 0.3.6 (Drive, Gmail, SMS, WhatsApp, websites, documents) | Google Picker / Drive sign-in (Phase 3) |
| J. Documents | Personal Vault (people, documents, expiry, reminders), Documents, Warranties, Policies | Renewal history across all document types |
| K. Family | Family members inside Vault (records only) | **Shared family groups are missing**. They need cross-user sharing rules (RLS), a security design and review. |
| L. Reports | Monthly money report, chit/lending/interest reports, CSV/PDF | Weekly summary; task completion report |
| Daily check-in, morning/evening summary | Daily "log expenses" and "bank interest" reminders | Morning and evening summaries |
| Voice entry | Voice input in the AI assistant | Voice for Quick Add (Phase 4), always confirmed before saving money |
| Languages | English only; text is written in the templates | **Telugu needs every screen's text moved into translation files.** That touches hundreds of files and needs a translator for Telugu. |
| Onboarding | Welcome, sign-in, consent, permissions, screen tours | Module picker, language, time zone |
| Admin console | Users, roles, analytics, audit log, content, releases, support | Crash reports; feedback inbox review |
| Free product | No paywall or ads anywhere | Keep it that way |

## 3. Phases

**Phase 1 — Core daily experience (this change)**
1. Tasks module: create/edit/delete, complete and undo, priority, due date and time, categories,
   daily/weekly/monthly/yearly/custom repeats, reminders, search and filters, and a completed history that is never deleted.
   New tables `tasks` and `task_completions` (migration `20261223000035_tasks.sql`).
2. Home: a "Today" card (due and overdue tasks, tick off in place) and a Tasks shortcut.
3. One Quick Add on Home: expense, income, task, note, event, reminder, document, Smart Link,
   loan payment.
4. Morning and evening summaries: optional notifications at times the user picks.
   Nothing new is stored on the server; the settings go in the existing settings record.
5. Screen tours for the new screens.

**Phase 2 — Money:** budget alerts review, weekly money summary, task and money reports.

**Phase 3 — Documents:** one renewal history for Vault, Warranties and Smart Links;
Google Picker / Drive (needs a Google Cloud OAuth client and consent screen review).

**Phase 4 — Smart features:** voice Quick Add with confirmation; hide/reorder Home sections;
weekly insights; **family groups** (separate design + security review first).

**Phase 5 — Launch:** languages (English + Telugu), crash reporting, performance and security
testing, Play Store listing and privacy review.

## 4. Decisions needed from you

1. **Telugu:** move all text into translation files (large, touches every screen) — when, and who translates?
2. **Family sharing:** go ahead with a design for shared groups? It changes who can see which rows.
3. **Local-first:** keep the current cloud + encrypted offline cache (recommended), or plan a local-only mode?
4. **Infrastructure cost plan:** needs your current Supabase plan and the number of active users.

## 5. Rules kept in every phase

- No existing data is changed or removed by migrations; new tables only, owner-only RLS.
- Calendar layout unchanged; past dates and completed items stay visible.
- No new Android permissions; no OTPs stored; no reading of all SMS.
- Every database change is pushed to production only after you approve it.
