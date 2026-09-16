# LD-07 — Drop the relay's browser page door

ID: LD-07
Status: needs-info
Type: task
Created: 2026-09-09
Spec: [Launch decoupling](../spec.md)

## Problem

A phone without the Tend app can open `https://<relay>/h/<home>/` in a
browser. That door has no app on the phone to hold a key, so nothing seals it:
TLS terminates at the relay and the relay carries the page, the API calls and
the conversation in plaintext down the home's socket. It also shares one
origin across every home in path mode, so a phone paired to two homes on one
relay overwrites its own pairing, and a page of one home can reach for another
home's key material once it knows its id (`apps/relay/README.md`, Doors).
The sealed pipe door, which the launcher and native shell use, has none of
these problems, and the app exists on both phone platforms. Keeping the page
door means the relay operator can read one path, and every privacy note has to
carve it out.

## Outcome

The relay carries sealed pipes only. Every door it offers is one the relay
cannot read, and the privacy note says so without exceptions.

## Acceptance criteria

- [x] (LD-07a, #186 merged 2026-09-14) Remove the `/h/<hostId>/…` and subdomain page routes, the `x-tend-base`
  rewrite, the same-origin proof, `offlineDocument` and `ALLOWED_HOMES`'s page
  semantics from `apps/relay/relay-core.ts`; keep `/hosts`, `/pipe` and
  machine enrollment. Both hosts pass `relay-suite.ts` with the page cases
  deleted.
- [ ] The daemon's phone gateway no longer serves the base-relative page for
  relay traffic; LAN `/pipe` and the launcher path are unchanged.
- [x] A phone that opens a relay URL in a browser gets a short page saying to
  install the app and scan the pairing QR, nothing else (#186).
- [ ] `README.md`, `apps/relay/README.md`, `docs/architecture.md` §10 and
  `docs/mobile-connections.md` drop the page-door text; the privacy note in
  LD-03 states that the relay reads no door.
- [ ] `docs/mobile-first-run.md` is checked for any step that relied on the
  browser fallback.

## Open questions / prerequisites

Brian decided 2026-09-09 to drop the door rather than gate it. If a no-app
fallback is ever wanted again it should be a sealed web client that holds its
own key, not a plaintext door.

## Comments

2026-09-09 — Opened at Brian's request after the relay explanation: "create a
ticket to drop the page door".

2026-09-16 — Backlog sweep. LD-07a (the relay half) merged as #186 with 111 relay tests green; the README, `docs/architecture.md` §10, `docs/mobile-connections.md` and `docs/mobile-first-run.md` already carry the install-the-app wording. LD-07b (the daemon's carrier removal) sits on `codex/installation-ld07-daemon-cleanup`, unmerged, and `.scratch/installation-updates/ld07b-verification.md` records a blocking finding: the phone-home-sidecar test that reaches an independently credentialed remote with the Mac absent used the removed plaintext `/i` routes, and `createMachineLink` accepts no seal key, so every machine pipe refuses 4403. Closing this ticket needs a decision from Brian on a durable machine seal (Runtime-owned, handed through the trusted connection) — hence needs-info. The daemon-side page serving and the docs criteria are otherwise done in that branch.
