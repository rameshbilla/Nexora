# Customer portal

Tenants and borrowers sign in to Nexora and see their own rent and loans. The owner manages them in Profile → Customers.

## Who can do what

| | Owner | Customer |
|---|---|---|
| Rent, loans and payments | adds and changes | reads own only |
| Customers, invitations, suspension | yes | no |
| Receipts and statements (PDF) | for all own customers | own only |
| Other Nexora modules | own data | own data |
| Admin Console | super admin only | no |

An owner is the super admin, or a user the super admin allowed in User management ("Allow own customers").

## How the data is protected

- Customers have no access to the rent, loan or customer tables of the owner. They read through `portal_data()` and `portal_receipt(kind, payment)`, which find the customer from the session. No customer id is accepted.
- Owner functions check `is_portal_owner()` and that the customer belongs to the caller. Activation and status functions run only with the service role.
- Suspending refuses every database request at once (`portal_request_check`, run by PostgREST before each request), bans the sign-in and ends the sessions. No record is deleted.
- Invitation and reset codes have 16 characters, work once, and expire after 7 days (reset: 24 hours). Only a SHA-256 hash is stored. Attempts are limited.
- Suspending someone who already had a Nexora account before joining only closes the access to this owner's records.

## Invitations

There is no SMS or WhatsApp provider. The app makes the message, and the owner sends it from their own WhatsApp or SMS. The app says "shared", never "delivered". A password is never sent.

## Receipts

The first time a payment's receipt is opened, the server stores a copy of the facts under a number like `NXR-2026-000001`. Only verified payments get one. If the payment is corrected or reversed, the receipt is cancelled, and a corrected payment gets a new number. The phone makes the PDF, in English or Telugu.

## Reminders

`portal_run_reminders()` runs hourly and calls the `portal-reminders` function, which uses the app's own rules (`supabase/functions/_shared/portal-rules.js`). After changing `portal.ts`, `rentals.ts`, `lending.ts` or `day-math.ts` in `src/app/shared/domain`, run `node scripts/build-portal-rules.mjs` and deploy the function; a unit test fails until the file is rebuilt.

## Going live, in this order

1. Apply migration `20261230000041_customer_portal.sql`.
2. Deploy `customer-access`, `customer-status`, `portal-reminders`, `push-send` and `data-export`. JWT checks are set in `supabase/config.toml`.
3. Optional: publish `web/portal` with `firebase.portal.json` (hosting target `portal`), then set `portalUrl` in the environment files. Until then invitations carry the code and the APK link.
4. Release the app. "Forgot password" and activation need step 2.
