# WC-19 — The daemon authors a send made inside an agent-called action as that agent

ID: WC-19
Status: done
Type: feature
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [WC-12](12-reported-by-mail-still-alarms.md) criterion 4, "follow-up noted, not done" (closing proof row #4: "DONE as a note, but unhomed")
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

An agent can call a context action that sends mail through the context's handle
(`tend.sessions.send`). The daemon stamps that message `{ kind: "context", contextId }`
(`apps/daemon/src/sessions/session-host.ts`, `verbsFor`, around line 2607), so the recipient cannot
tell which agent it came from. WC-12 worked around this in userland: the Workers `message` action
stamps `reportedToSupervisorAt` on the roster entry, so `scanRests` sees the report.

The daemon already knows the caller for loads. `context-activation.ts handleFor(actor)` authors a
Worker's `landReplacement` as `{ kind: "session", id, machine }` (WC-08). It does not do the same for
mail. The note lived only in WC-12, so closing WC-12 would lose it
([closing proof](../../closing-proof-2026-09-23.md), WC-12 row #4).

## Outcome

A send made inside an action an agent invoked is authored `{ kind: "agent", sessionId }`, so the
mailbox alone is enough for rules such as `scanRests`. A send from a loop, an arrival or a
user-invoked action still reads `{ kind: "context" }`.

This changes rebuild-plan §5 ("a context closure may send … author stamped `{ kind: "context" }`"),
so Brian decides first, and the plan is amended if he accepts.

## Acceptance criteria

- [x] Brian decides whether the change is wanted, and whether the context is still named (e.g.
  `via: contextId`). If it is wanted, `docs/rebuild-plan.md` §5 is amended.
- [x] A daemon test: an agent calls an action that sends with `sessions.send` to another session, and
  the recipient's `messages` shows `from: { kind: "agent", sessionId: <caller> }`. The same send from
  the context's loop shows `{ kind: "context", contextId }`.
- [x] The agent's direct reach is not widened: the action's send is still checked against the
  context's reach, not the agent's.
- [x] `lib/supervisor-mail.ts` `scanRests` counts the report from the mailbox alone. The
  `reportedToSupervisorAt` stamp is kept or removed, and the choice is recorded.

## Comments

2026-10-01 — done. Brian ruled (answers to the [messaging design](../messaging-design.md) §7): a
send inside an action an agent invoked is signed `{ kind: "agent", sessionId }`; one the person
pressed is signed `{ kind: "user" }`; a station loop, arrival or lifecycle send stays the station's.
`meta.via` names the station and action either way. `rebuild-plan.md` §5 is amended and ADR
`docs/adr/2026-10-01-mail-metadata.md` records it. Tests: `session-mail.test.ts` ("an action an
agent invoked signs its mail as that agent…", "an action the person pressed signs…", "a station
closure's mail is the station's…") and `stations/station-mail.test.ts`. Reach is unchanged by the
signature: since the same build every agent already reaches every session on its daemon. The
`reportedToSupervisorAt` stamp is removed; `scanRests` reads the mailbox alone.
