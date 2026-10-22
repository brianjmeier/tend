# UPK-26 — A finished review is kept as the PR's record when its PR merged or its own push moved the head

ID: UPK-26
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

A reviewer that finished after its PR left the board, or after its own
simplification push moved the head, was refused (report R-31, report 26 on
dev-brian; R-32). The cleanup lane retires every session on merge and
`retired` in `lib/lanes/memory.ts` empties sessions and bindings, so the late
report hit `No pull request remembers session` in
`stations/prs/report-action.ts`. After its own push, `settleEnded` abandons the
assignment as closed and the self-review lane starts a new reviewer at the new
head, retiring the old one. The findings had nowhere to go, and the brief tells
the reviewer never to post.

## What

- Lane memory keeps `lastAssignments` (session → lane, assignment, head),
  written by `bindExecution` and kept through `retired` and a lane's
  replacement. `makeLaneStore` answers `lastAssignmentOf(sessionId)`.
- When a `reviewed`, `nothing` or `failed` report from a review or self-review
  session has no owner, or its admission is unknown or stale (closed or
  replaced), it is accepted as a record: a `land: false` line in the ledger and
  `{accepted: true, recorded: true, note}` saying the PR merged or moved on and
  that nothing posts. A fixer's late report is still refused as before.
- Keeper ruling: a late `reviewed` report from a superseded self-review
  assignment whose head equals the PR's current head settles the current
  self-review round when that round has not reported yet. The station files it
  as the round's report, retires the newer reviewer, and says so in the answer.
  At an older head it is a record only, and the newer reviewer keeps its round.

Tests in `stations/prs/ticks.test.ts`: a reviewer whose PR merged is recorded
in the ledger and nothing posts; a superseded self-reviewer's APPROVE at the
current head marks the draft ready and retires `sess-2`; at an older head it is
recorded only and `sess-2` keeps its round.

## Comments

Fixed by the commit containing this ticket, `fix(prs): a finished review is kept
as the PR's record when its PR merged or its own push moved the head` (station
code; reload).
Mirrored in ai-sharing's `brian-setup/tend/contexts/`: `bridge.ts` and
`memory.ts` copied into every context's `lib/lanes/`; `store.ts` patched in
place in each, since the mirror carries `seededRefusal`; `prs/` gets
`report-action.ts`, the patched `store.ts` and the tests. The mirror's
`ticks.test.ts` cannot load there (no `tend` package resolves), so its
`lib/lanes` suites are its proof.

Red: the merged and the at-current-head tests failed with `No pull request
remembers session sess-1`. Green: the `stations/prs` and `lib` suites (1781
pass), `bun install --frozen-lockfile`, `bun run check-types` and
`bun run check-deps`.
