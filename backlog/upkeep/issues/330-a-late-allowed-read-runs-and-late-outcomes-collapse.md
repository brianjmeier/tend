# UPK-330 — A read the checker allows after its call stopped waiting runs and mails its answer, and late allowances collapse into one mail

ID: UPK-330
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-452 (report 267). On 2 Nov the Workers lead ran `actions.workers.inspect` one Worker at a time. Safety answered after each call had stopped waiting, so each failed, and about 30 mails then asked the lead to make each call again by hand. `apps/daemon/src/permissions/call-gate.ts`'s `settleLate` stored a `LATE_PASS_MS` pass and mailed `lateAllowedText` per call, the same for reads and writes, and nothing batched.

## What

- An action may set `readOnly: true`, the station's word that it changes nothing. It never skips the checker. `ACTION_FIELDS` tells a station whether the running Tend hears the field.
- A read-only action's call through Tend's own door, allowed late, runs at once under a pass for that one run, through the usual admission (`lateRead` on the hosting port), and its answer is mailed with the call. An answer over `LATE_ANSWER_MAX_CHARS` is cut and says how much was left out. A failed run mails why; a run silent past `LATE_READ_MAX_MS` says so.
- A program-door call (`mcp__tend__…`) keeps the re-call: its run would be judged again at the Tend door.
- A late outcome is held while the session has any other check still deciding, for at most `LATE_MAIL_WINDOW_MS` on the injected clock, and all of them go as one mail. With nothing else deciding it goes at once, so a lone late write is told as before.
- Writes keep the re-call and the `LATE_PASS_MS` pass. Late denies stay refusals.
- The pending text of such a read says the checker is still deciding and the answer comes by mail.
- Workers and Pull Requests mark their reads through `readsMarked`, which sets nothing on a Tend that lacks `readOnly`.
- `docs/adr/2026-10-09-permission-gate.md` has the amendment.

One existing gate test changed: two calls late at once, one answered, now waits for the other or the window before mailing.

Tests: `call-gate.test.ts` (three reads one mail, reads made one after another, a write beside reads, a late deny, a cut answer, a failed and a silent run, no pass left behind), `session-host.test.ts`, `station-hosting.test.ts`, `index.test.ts`, `action-titles.test.ts`, `prs/read-only.test.ts`, `workers/settings.test.ts` (each station against a Tend without the field).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
