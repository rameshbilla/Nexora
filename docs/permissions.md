# Android permissions

Nexora requests the smallest set of permissions it needs. This list matches
`android/app/src/main/AndroidManifest.xml` and feeds the Play Console Data safety form.

| Permission | Build | Why | When asked |
|---|---|---|---|
| `INTERNET`, `ACCESS_NETWORK_STATE` | all | Sync with Nexora's servers | Install time (normal) |
| `POST_NOTIFICATIONS` | all | Bill, EMI, renewal and subscription reminders | After onboarding, or Settings → Notifications |
| `USE_BIOMETRIC` | all | Optional app lock | Install time (normal) |
| `RECEIVE_BOOT_COMPLETED` | all | Re-create scheduled reminders after a reboot | Install time (normal) |
| `READ_SMS` | `smsEnabled` flavour only | Read bank SMS on the device | Only if Google approves the Permissions Declaration |

## Deliberately not requested

| Permission | Reason |
|---|---|
| `SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM` | Reminders use inexact alarms; a few minutes' drift is fine for due dates. Removed from merged manifests with `tools:node="remove"`. |
| `BIND_NOTIFICATION_LISTENER_SERVICE` | Reading other apps' notifications to get SMS content would work around the SMS policy. Not used. |
| `RECEIVE_SMS`, `SEND_SMS` | Not needed. |
| Camera / storage / media | Documents come from the system photo picker, document picker and the share sheet, which need no permission. |
| Contacts, location, phone state | Not needed. |

## SMS and Google Play

Google Play allows `READ_SMS`/`RECEIVE_SMS` only for the default SMS app and a short list of
approved use cases, through the Permissions Declaration Form. Approval for a finance tracker
is not guaranteed. So:

1. The **`play`** flavour has no SMS code or permissions. Users add bank SMS with **Share to Nexora**
   (ACTION_SEND, no permission) or by pasting. Email covers most bank alerts.
2. The **`smsEnabled`** flavour adds `READ_SMS` and `SmsInboxPlugin`, which reads only messages from
   commercial sender IDs (e.g. `VM-HDFCBK`) and parses them on the device. Ship it only after approval,
   with a prominent in-app disclosure before the permission prompt.

Build commands: `./gradlew assemblePlayRelease` (store) and `./gradlew assembleSmsEnabledRelease` (only after approval).

### Testing with a side-loaded APK

`npm run apk:test` builds `android/app/build/outputs/apk/smsEnabled/debug/app-smsEnabled-debug.apk`.
On Android 13+ the SMS permission of a side-loaded app may show as **"Restricted setting"**. To allow it:
Settings → Apps → Nexora → ⋮ (top right) → **Allow restricted settings**, then grant SMS.

### Contacts

Not requested. No feature needs it today. If a feature is added later (for example naming UPI payees
from contacts), add `READ_CONTACTS`, explain it on the permissions screen, and declare it in Data safety.
