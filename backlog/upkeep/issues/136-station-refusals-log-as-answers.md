# UPK-136 — A station refusing bad input is logged as an answer, not as a daemon error the log watcher files

ID: UPK-136
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-213 (report 109), after R-200, R-202 and R-203. When the PRs station refused an agent's report (a 147-character consequence), the daemon logged `[tend] actions.prs.report threw Error: …` at error, and the log watcher filed it as a Tend failure. `action-failure-line.ts` treated every Error subclass as a bug, and station refusals are subclasses (`ReportRefused`, PRs' `Refused`, `LeaseRefusal`, the lanes store's `NotOwed`, `LaneBusy`, `CannotRetry`).

## What

- `packages/tend` exports `Refusal` (`refusals.ts`), named `"Refusal"`, documented in the package README: an action's answer to its caller.
- `actionFailureLine` logs a `Refusal`, a subclass of it, or any error named `"Refusal"` at warn as `[tend] <op> answered: <message>`. Other Error subclasses stay error/`threw`, and git fatals stay error whatever carries them. The caller still receives the message unchanged.
- The station refusal classes extend `examples/stations/brian/lib/refusal.ts`, a local `Refusal` named `"Refusal"`. It does not import the SDK class: the PRs view graph reaches `lib/lanes/store.ts`, and a browser bundle may not import the daemon SDK (the visual harness gate refused it). The daemon reads the name, so no new daemon call is made, and an older daemon logs it as before.
- Tests: `action-failure-line.test.ts` (a Refusal and a subclass answer; an error named Refusal answers; a RangeError and another subclass still throw; a Refusal carrying a git fatal is an error), `lib/refusal.test.ts`, and `prs/report.test.ts` (a 147-character consequence is refused with the same message, as a Refusal).

## Comments
