# Mobile notifications and entry points

Pair the phone directly with a daemon that stays up, such as the devbox. The
relay must also stay up independently of the Mac. Run Home and the Tendies
that need to work while the Mac sleeps on that daemon. A phone paired only
to a sleeping Mac cannot reach a different daemon with the Mac’s keys.

## What reaches the phone

The phone registers its delivery address and a separate routing key on its
authenticated, sealed connection. The key is derived with HKDF from the
phone’s private pairing seed and scoped to the device. The daemon keeps the
address and key with the pairing, excludes them from device listings and
drops them on revoke, re-pair or rekey.

A visible, focused app reports activity every ten seconds for up to one
minute after input. Daemons pass activity to their linked peers. An activity
report expires after 25 seconds. A new question, a change to its options or
a missed deadline starts a two-second grace period. While any device is
active, delivery waits. A question that is answered or withdrawn before
delivery drops out. The first list of open questions establishes a baseline.

The paired daemon sends the wake-up through the Android sender described below or directly to a provider you configure. The push
service sees a device token, timing, a fixed-size encrypted ticket and,
for APNs, the generic alert “A Tendy has a question.” The ticket encrypts
the padded asking Tendy’s id with AES-256-GCM and a fresh random nonce.
Neither provider gets the name, question, shared text, pairing or key.
The app opens the ticket locally and reads the garden over the end-to-end
encrypted relay. The relay needs no provider credentials or new endpoints.

## Android releases

Install matching versions on the phone and the computer. At the first
connection, press **Turn on alerts** and allow Android notifications.
In **Find → Settings → This phone → Alerts**, wait for **On, even when Tend
is closed**. A Linux devbox needs no Firebase setup. It must stay online
and be able to reach the [notification sender](../../../alerts/README.md).
Opening a question still needs a connection to the paired computer.

When you turn on alerts the Android app sends its FCM token and a random
challenge to the sender over HTTPS. The sender encrypts the token under
its own server key and returns the resulting address only to that phone
through FCM. The phone accepts it only for the current challenge and passes
it to its paired daemon. An alert request carries the address and a sealed
ticket. The sender can read the token and delivery time, but has no ticket
key or access to the conversation.

## Other Android builds and Apple push

Only builds that use another Firebase project or APNs need the following
configuration on the machine running the paired daemon. Keep private keys
out of the app, version control and build variables.

| Daemon variable         | Value                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| `TEND_FCM_CREDENTIALS`  | Path to the Firebase service account JSON with permission to send FCM messages for the Android app’s project |
| `TEND_APNS_TEAM_ID`     | Apple developer team id                                                                                      |
| `TEND_APNS_KEY_ID`      | APNs signing key id                                                                                          |
| `TEND_APNS_KEY_FILE`    | Path to that key’s private `.p8` file                                                                        |
| `TEND_APNS_ENVIRONMENT` | `production` by default, or `sandbox` for development tokens                                                 |

FCM uses the HTTP v1 API. APNs requires an HTTP/2-capable curl. Its URL,
bearer and body go to curl on stdin. Both providers get a five-minute
message lifetime. Invalid tokens are retired without unpairing the phone.
Transient failures get two retries, after ten seconds and one minute.

## Phone builds

Android builds with FCM use four public app settings from the Firebase
Android app for `dev.tend.window`. The phone beta workflow takes them from
repository variables with these names.

| Variable                   | Firebase value         |
| -------------------------- | ---------------------- |
| `TEND_FIREBASE_APP_ID`     | Android app id         |
| `TEND_FIREBASE_API_KEY`    | Android client API key |
| `TEND_FIREBASE_PROJECT_ID` | Project id             |
| `TEND_FIREBASE_SENDER_ID`  | Project number         |

Omit all four to build without Firebase. The widget, conversation bubble
and share target work independently of Firebase. Android 11 and later can
float the conversation when notifications and bubbles are allowed. Choose
the Tendy in Settings → This phone. The widget and bubble use Home until
a different Tendy is selected.

Android offers notifications when a paired phone first connects. The phone
remembers the choice until the person changes it in Settings or forgets the
pairing. If Android blocks alerts for Tend or its questions channel, the
Alerts row opens the relevant system settings.

Without Firebase, while waiting for a token, or if the computer refuses
registration, the phone can post a local alert for a new question received
on its live connection while Tend is out of view. The first list establishes
a baseline. The app uses the same encrypted ticket for opening the question.
The official build uses the shared sender automatically once registration completes.

For Apple distribution, the main app needs production push and the app
group `group.dev.tend.window`. The widget and share extension each need
that same group. The phone beta workflow reads the two extra base64-encoded
profiles only in its existing protected identity step.

| Bundle id                | Profile secret         | Build environment after import      |
| ------------------------ | ---------------------- | ----------------------------------- |
| `dev.tend.window`        | `IOS_MOBILE_PROVISION` | `APPLE_PROVISIONING_PROFILE`        |
| `dev.tend.window.widget` | `IOS_WIDGET_PROVISION` | `APPLE_WIDGET_PROVISIONING_PROFILE` |
| `dev.tend.window.share`  | `IOS_SHARE_PROVISION`  | `APPLE_SHARE_PROVISIONING_PROFILE`  |

Omitting both extra profiles retains the existing app-only signed build.
The simulator build includes both extensions. On iPhone and iPad the
draggable bubble lives inside Tend. The share extension keeps text, links, and
media in the app group. Opening Tend puts them in Home’s composer.

[Share routing and toolkit example](../../../../docs/agents/shares.md)
