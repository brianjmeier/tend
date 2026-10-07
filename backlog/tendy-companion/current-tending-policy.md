# Current tending implementation and migration boundaries

Source inventory from October 6, 2026. This describes the existing authored
Day/Workers behavior, not a completed AFK-independent Tendy implementation.

## Instances that already exist

| Instance | Identity and owner | Scope |
| --- | --- | --- |
| Inherited assistant | Day session identified by `day-assistant`; `ensureAssistant` reuses/revives it, spawning only when none remains | Already independent of AFK; current reads, proposals, reviewed Worker reach and user-selected capabilities |
| Worker double | Separate Day session with ref `{kind: "double-for", id: workerSessionId}`; durable book records Worker/epoch/double | Exact claim grants; it does not become the Worker's lifecycle owner or supervisor |
| Checker | Separate Day session with ref `{kind: "double-review", id: callerSessionId}`; reviewer book maps caller/checker | Judges calls with exact transcript-read reach; it does not answer the Worker |
| Worker supervisor | Authored roster's `supervisor`, `root`, `role` and `origin` relationships | Existing background-child control and supervisor mail; distinct from doubles |

Inspect `examples/stations/brian/stations/day/assistant.ts`, `station.ts`,
`doubles/dispatch.ts`, `doubles/review-run.ts`, and shared
`examples/stations/brian/lib/{roster-entry,worker-launch,supervisor-mail}.ts`.
These meanings stay in trusted station code, never a Tend core role enum.

## Current AFK coupling

Day's `doubles/runtime.ts` uses one open AFK window. `claims.ts` claims fresh
resting/dialog signals after the window start; stale/missing feeds refuse
claiming. Older unfiled ticket suggestions have different eligibility.
`store.ts` serializes durable claims, decisions, assignments, closure and review
in the existing doubles book.

Back stops new deliveries but allows delivered undecided claims up to ten
minutes to finish handover, then revokes exact epochs. Night also participates
in the AFK window. A double's process/history remains; retirement waits for its
Worker's retirement, closed windows and reviewed executed answers.

Rest is not Stop tending: committed mail can wake a resting double. Archive is
not Stop tending: the durable assignment may conflict with recreating it.

The feed has lifecycle/activity/input-revision/roster/needs facts. It has no fact
proving the person is looking at a session. Catch up's `isUnattended` means
missing/silent double or closed epoch, not viewing attention. Back-burner is a
Day focus stamp; it does not start tending today.

## Existing powers and actions to retain

Reuse `openAssistant`, `talkToDayAbout`, `doubleBrief`, Worker transcript reads,
`standDoubleAnswer`, `changeDoubleAnswer`, `talkToDouble`, and ordinary Worker
answer/reply operations where their current contracts apply.

Double replies remain attributed, claim-bound and retry-stable. Structured
answers reject permissions, confirmations and secrets. Existing reviewed
rulings reject merge/deploy/delete/spend/messages to other people. Current
station-source/stage/replacement grants also exist; publication requires the
person's recorded Allow. Do not accidentally omit these from capability
inventory or widen them through branding.

Relevant sources: `doubles/{dispatch,gate,escalation,close,retire,catch-up}.ts`,
Workers `worker-interaction.ts`, and shared `asks-actions.ts`. Launch skills and
files are pinned; renaming is not permission to replace instructions.

## Required policy work

[TENDY-03](issues/03-session-tending-controls.md) needs durable per-session
intent and enforceable termination separate from presence. Preserve existing
claim IDs, epochs, double/checker IDs, history, grants and handover state. Reuse
one effective relationship when several rules cover a session, explaining its
sources without duplicating actions.

Confirmed: Pause overrides every activation rule until explicit Resume, across
restart. Each assignment has a user/Tendy-agreed deterministic and/or bounded
end condition. Returning from AFK must not end independently agreed tending;
legacy away coverage keeps its original limits.

Still to design: admission versus already-running-action semantics; handling an
already-waiting question at Start; supported deterministic completion signals;
expiry/handback; supervised Worker overlap; and initial eligible sessions.
Start with the existing supported Worker seam rather than claiming arbitrary
station sessions work. Owning stations need their own adapters for new domains.
