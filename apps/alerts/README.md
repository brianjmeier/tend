# Android notification sender

Tend’s Android release uses Firebase project `tend-android-f764d0cb`.
The sender runs in the separate Vercel project `tend-alerts-f764d0cb`.
It has no pairing data, garden connection, database or Google private key.
See [phone delivery](../daemon/src/phone/providers.md) for what reaches
each party and how to test the phone.

## Deployment

The function runs on Node.js. From the repository root, build only the sender
in an empty staging folder. In that folder use the Vercel CLI to link the
existing sender project on the maintainer’s personal team and check its
identity before deploying.

```sh
stage=$(mktemp -d)
mkdir "$stage/api"
bun build apps/alerts/api/push.ts --target=node --format=esm --minify-whitespace --outfile="$stage/api/push.mjs"
cd "$stage"
vercel link --project tend-alerts-f764d0cb
vercel project inspect
vercel deploy --prod
```

The production environment holds `TEND_ADDRESS_KEY`, a random 32-byte
value encoded as 64 hexadecimal digits. Only the sender uses it to wrap
FCM addresses with AES-256-GCM. Replacing it invalidates old addresses.
To register again, turn alerts off and back on. Keep this key out of the
Android build, daemons, logs and source control.

The Google workload identity pool `tend-host` trusts the Vercel team issuer.
The provider checks the production subject, team ID, project ID and environment.
Only this subject can impersonate the `alerts` service account. Its custom
role grants only `cloudmessaging.messages.create`. A Vercel OIDC token
is exchanged for a short-lived Google credential at request time.
See [Vercel federation with Google Cloud](https://vercel.com/docs/oidc/gcp).

## Delivery

A registration POST takes a Firebase token and a challenge. Only the device
receives the address, in a silent message with that challenge. A delivery POST
accepts an address and a fixed-size ticket. Neither operation accepts a title,
body, link, topic, or arbitrary Firebase payload. Responses carry no tokens
or provider details. HTTP 202 means Firebase accepted the message, 410 retires
the address, and 429 or 503 lets the daemon retry. Each warm instance limits
requests by a hash of the destination. These counters are local to that
instance. Hosting quotas apply across the account.

Run `bun run test ./apps/alerts ./apps/daemon/src/phone ./apps/phone/src/android.test.ts`.
For a live check, pair a fresh Android test device that has Google Play
services, allow alerts and wait for registration. Put Tend in the background
and let Android terminate its process. With no active Tend window, raise
a question in the test garden. Confirm one generic notification arrives
and opens that question. Turn alerts off and confirm the next question
leaves the device quiet.
