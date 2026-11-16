# UPK-485 — Asking for Google Cloud access works in every program a Worker runs, not just pi

ID: UPK-485
Status: done
Type: bug
Created: 2026-11-16
Project: upkeep

## Why

R-704 (report 348). Brian, 16 Nov: "the ask gcloud tool should work on any program, not just pi". With Google Cloud sign-in for workers on, only pi Workers got `ask_gcloud_auth` / `ask_gcloud_revoke`: `lib/workflow-profile.ts` handed `gcloudAuth` to pi alone as an extension using pi-only `ctx.ui.confirm` / `ctx.ui.input`. Claude Code, Codex and OpenCode Workers had no way to ask. Station code had no private channel for the sign-in code either: a station's ask is answered by mail to the agent (`agentAnswers`), so a code would land in the transcript, and only Tend's own sign-in asks had a private secret handler.

## What

Daemon and SDK:
- `tend.sessions.askForStation(id, { context, question, answer, answered, closed })` (station handle only, not on the wire): `answer` is `words` with options or `secret` with `open()`, the address the person's Open press gets. The answer goes to the station's `answered` callback; the session hears the words it returns. A secret is kept nowhere: the record says "Answered; the value went to its station only.", nothing mails it. A thrown `answered` refuses the value to the person and leaves the question open. Withdrawal, archive, or a retired activation calls `closed` or closes it unanswered without the value.
- `apps/daemon/src/sessions/station-asks.ts` owns the waiters. `AskAnswerHandler` gains `open` and `secretWords`, so sign-in and station secrets share one private path (`answerSecret`), and `askOpen` goes through the raiser's handler.
- `STATION_ASK_ANSWERS` exported from `tend` for feature detection.

Workers (`examples/stations/brian`):
- `askGcloud { mode, scope }` and `revokeGcloud { mode }`, offered to every program when `gcloudAuth` is on and the daemon has station asks (`lib/gcloud-asks.ts`). Allow / Deny names the scope; Allow starts `gcloud … login --no-launch-browser` through the activation-held spawn with the station's environment, then the secret question; the code goes to gcloud's stdin only. Revoke / Keep before revoking.
- The scope rules move into the `worker-gcloud` skill every program carries.
- On a Tend without station asks (`StationIo.stationAsks`, read from the SDK at the composition root), pi keeps its extension and no actions are offered. The extension goes in a follow-up once every machine runs this build.

Tests: `apps/daemon/src/sessions/session-asks.test.ts` (station secret and words asks, no value in mail/state/widget, refusal, close on withdraw/archive/retired), `examples/stations/brian/lib/gcloud-asks.test.ts` (fake gcloud: approve, secret, deny, retry, revoke), `stations/workers/worker-program.test.ts`, `stations/workers/tend.station.test.ts`, `workflow-profile-catalog.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
