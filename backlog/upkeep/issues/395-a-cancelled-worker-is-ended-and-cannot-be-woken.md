# UPK-395 — A cancelled Worker is ended and cannot be woken

ID: UPK-395
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-534 (report 243). zesty-eagle cancelled Opus builder c48b7e8e on #4403 and replaced it with a Sonnet builder. The cancelled Worker woke later on mail and rebased #4403 locally, so two builders stood on one branch until it was told by mail to stand down.

`cancel` in `examples/stations/brian/lib/worker-recovery.ts` aborted only the running turn and recorded `cancelRequestedAt`. The session stayed live, so later mail or a monitor woke it, and its monitors stayed armed. Retry went through `controllableWorker`, which refuses archived entries.

## What

- Cancel ends the Worker: it records `cancelledAt` and keeps the clone (`cloneRetention`) before it stops anything, aborts a running turn, archives the session so the daemon holds later mail instead of waking it, removes every monitor the Worker's slot owns, and marks the entry archived with a cancelled result once stopped.
- The workspace and transcript stay: nothing is reclaimed, and logs still read the cancelled Worker.
- Cancelling it again answers `stopped` without a second abort or archive. A cancel whose archive failed is not yet ended and runs again in full.
- Retry accepts a cancelled entry and launches a linked replacement (`retryOf`). Every other control (archive by workerId, monitor actions) still refuses it as archived.
- Restoring the archived session by hand clears `cancelledAt` with the other retirement fields.

## Comments

- Tests in `examples/stations/brian/lib/worker-delegation.test.ts`: cancel of a running Worker (cancellation kept before the abort, session archived, monitors removed, clone kept through cleanup, no Worker capabilities left), cancel of a resting Worker and a repeat cancel, retry from a cancelled Worker.
- Archiving the session also archives the cancelled Worker's own sub-Workers, as archiving any Worker does.
