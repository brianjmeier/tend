# ST-26 — The repair-spawn tests wire a whole `ConversationCustody`, not a one-member partial

ID: ST-26
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none (builds on `claude/close-gaps-stations`)
Spec: [Stations](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [ST-19](19-fix-with-an-agent.md), the 2026-09-23 stations gap pass review (a robustness note)
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

`recordRepairSpawns` in `apps/daemon/src/contexts/context-hosting.test.ts` wires the session host
with a custody that implements only `spawnInto`. The stations gap pass typed it as
`Pick<ConversationCustody, "spawnInto">` and cast it to `ConversationCustody`. Seven other tests
inject a partial custody the same way: `session-host`, `session-mail`, `procedures`,
`session-transcript-pages`, and `context-hosting` around line 2753. If the spawn path ever reaches
another member, those tests die with an undefined-call TypeError instead of failing a behavioural
assertion.

## Outcome

A shared test-support recorder implements every `ConversationCustody` member, records each call and
answers plainly. Tests wire a whole custody.

## Acceptance criteria

- [ ] A recording custody in `apps/daemon/src/test-support` satisfies `ConversationCustody` with no
  cast.
- [ ] The eight partial-custody casts are replaced by it.
- [ ] No `mock()` and no `spyOn`.
- [ ] The affected suites stay green.

## Comments
