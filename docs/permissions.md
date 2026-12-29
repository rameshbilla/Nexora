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
| `READ_CONTACTS` | all | Pick trip members from contacts (Trip Expenses → Add people → From contacts). Contacts are read on the device; only the people the user selects are saved (name plus one phone number or email). The address book is never uploaded. | Only when the user taps **From contacts** |
| `RECORD_AUDIO` | all | Ask the AI assistant by voice (mic button in the chat). Speech goes to the phone's speech recognizer; Nexora does not store audio. Added by `@capacitor-community/speech-recognition`, along with a `<queries>` entry for `android.speech.RecognitionService`. | Only when the user taps the mic |

## Deliberately not requested

| Permission | Reason |
|---|---|
| `SCHEDULE_EXACT_ALARM` | Optional exact-time bill / EMI reminders. Not granted by default; the user turns it on from App Settings → Exact-time reminders. Without it reminders still arrive (inexact, a few minutes' drift). |
| `USE_EXACT_ALARM` | Not used (alarm-clock apps only). Removed from merged manifests with `tools:node="remove"`. |
| `BIND_NOTIFICATION_LISTENER_SERVICE` | Reading other apps' notifications to get SMS content would work around the SMS policy. Not used. |
| `RECEIVE_SMS`, `SEND_SMS` | Not needed. |
| Camera / storage / media | Documents come from the system photo picker, document picker and the share sheet, which need no permission. |
| Location, phone state | Not needed. |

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

### Medicine Manager

Scanning a label needs no camera permission: the photo comes from the phone's camera app or the photo picker.
The text is read on the phone with ML Kit through Google Play services (the first scan may download the reader),
and the photo is uploaded to the user's private storage only when the medicine is saved.

Medicine records are health information. Data safety form: declare **Health info** as *collected*, purpose
*App functionality*, *not shared*, *optional*, with deletion available (Medicine Manager → Settings icon →
Delete all). Medicine questions are answered on the phone and are not sent to an AI service. Notifications
never name a medicine.

### Contacts

`READ_CONTACTS` is requested only when the user chooses **From contacts** while adding trip members, and
the screen works without it (members can be typed in or invited by email). Data safety form: declare
**Contacts** as *collected*, purpose *App functionality*, *not shared*, and *optional*. Only the selected
contacts' name and one phone number or email leave the device, stored as trip members visible to that
trip's members.
