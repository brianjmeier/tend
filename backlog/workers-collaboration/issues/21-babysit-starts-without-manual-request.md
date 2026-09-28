# WC-21 — Babysitting starts without a raw request popup

ID: WC-21
Status: needs-triage
Type: bug
Priority: unprioritized
Created: 2026-09-28
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

When a Worker asks PRs to babysit its PR, Pull Requests can show a waiting
`babysit` request as a popover with raw `sessionId`, `slot`, `checkout`, and
JSON, plus a Refuse button. Brian cannot tell what the request needs or why it
is still waiting. The screenshot on 2026-09-28 showed a request waiting three
days. A person should not need to accept this handoff for babysitting to begin.

The authored PRs protocol already tries to advance babysit requests on its
tick. Investigate why this one remained pending before changing the protocol;
an active Worker turn, a remote update, a failed move or compact, and a stale
request have different remedies. Do not replace durable handoff with a
best-effort UI action.

## Outcome

An accepted Worker request starts babysitting automatically when the Worker
finishes its turn. Pull Requests shows a short, useful status while the
handoff progresses and a clear reason and recovery action if it cannot.
Internal request fields and JSON are not presented as a decision for Brian.

## Acceptance criteria

- [ ] Reproduce the waiting request from the screenshot against the installed
  PRs/Workers station code and identify its actual pending phase and cause.
- [ ] A Worker's `babysit` action needs no second human press: after its turn,
  Tend compacts if possible, moves the same session to PRs, and starts one
  watch on the requested PR. A compact refusal is reported without blocking
  the handoff, as the current protocol promises.
- [ ] Pending, retrying and refused handoffs show the PR, Worker, current step
  and actionable reason in plain language. The raw request inspector does not
  appear as the normal babysit UI; other human-actionable requests retain
  their controls.
- [ ] Restart, remote reconnect or an uncertain reply cannot create a second
  babysitter, lose the durable request, or leave a perpetual unexplained
  waiting row. Verify at least one real handoff and recovery with computer use.

## Comments

2026-09-28 — Brian filed this from a Pull Requests screenshot. The visible
popover says `babysit`, `from Workers`, `waiting`, and displays internal input
fields with only Refuse. He wants the request to start babysitting directly,
without manual approval. This is a later backlog issue, outside the current
alpha.53 Worker/Day build fix.
