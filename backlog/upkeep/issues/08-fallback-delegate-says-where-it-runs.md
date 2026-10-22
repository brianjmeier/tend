# UPK-08 — A delegate that falls back from a spent program says so, in its answer and in the child's first message

ID: UPK-08
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

A delegate naming `claude-code` whose account was spent started on the fallback
ladder's next rung (pi · gpt-6.1-sol) without a word: the delegate answered
`accepted` and the child's first message said nothing (R-41, R-42, R-52, R-53,
R-65). Brian ruled 2026-10-22: keep falling back, but say so. A child whose
program exited before reporting also read as returned with an unknown result.

## What

Daemon: `conversation-host.ts` splits `landingOf` into `choiceLandingOf` and
exposes a pure `landing(stationId, choice)`; the new read `sessions.landing`
(catalogue, procedures, station handle, test kit, installation station
targets) answers `{ program, model?, thinkingLevel?, fallbackFrom? }` without
starting anything. A spawn that lands on a fallback prefixes its first prompt
with `You run on <program> · <model> because <from> is spent until <resetsAt>
(<window>).` and answers `{ id, fallbackFrom }`.

Station: `worker-launch.ts` asks `sessions.landing` when a program is named
and the daemon offers it (a daemon without it, such as alpha.127, accepts the
delegate as before; R-73);
when it moved, the delegate answer carries `runsOn` and `because`, and the
roster entry keeps them as `fellBack`, which inspect shows.

`resultFromTranscript` maps a program exit with no report to `failed`,
`program exited before reporting`. A plain rest also reads `exited`, so the
signal is a crash Tend recorded: transcript status `failed`, a non-null
`exit`, or the session glance's `turnEnd.kind === "exited"` (passed in by
supervisor mail and inspect). An unreported plain rest stays unknown.

Tests: `conversation-host.test.ts` ("a spawn while its agent is spent"),
`worker-delegation.test.ts`, `worker-diagnostics.test.ts`,
`supervisor-mail.test.ts`.

## Comments

Fixed in tend (daemon, kit and station code; install). Station code mirrored
into the setup's `contexts/workers/` and pushed to ai-sharing `main` (2409ea8291).
