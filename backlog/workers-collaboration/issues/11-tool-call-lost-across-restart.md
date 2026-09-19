# WC-11 — A Worker's tool call in flight across a daemon restart wedges the session

ID: WC-11
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-19
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Worker `sess-af640e37-9c18` called `landReplacement` at 00:50:26Z
(2026-09-19). The owner's daemon was upgraded twice while that call waited
(alpha.41 at 01:32Z, alpha.42 at 01:47Z), and the host daemon on dev-brian
restarted with it. The call's answer — the receipt, settled on the host at
01:48Z — never reached the session: its conversation file ends at the tool
call, followed only by `model_change` records from two revives (01:35Z,
01:50Z). Mail sent to it afterwards sits in its mailbox undelivered,
`sessions.revive` and `sessions.abort` answer 200 and change nothing, no pi
process exists for it, and the board shows it `resting`. From pi's side the
turn never ended (a tool call without a result); from the daemon's side there
is nothing to end. The Worker will never report the landing it made.

## Outcome

A daemon restart (or a lost channel) while an action call is in flight ends
that call visibly: the session receives a tool result that says the daemon
restarted and the call's outcome must be re-read (for `landReplacement`, "call
again with the same askId"), the turn continues, and mail delivers as usual.
Where the daemon cannot reach the session's process, `revive` starts one and
the pending tool call is closed with that result before the first new turn;
`abort` on a session with no process clears its recorded in-flight call.

## Comments

2026-09-19 — Found at the end of the WC-07 live runs: the landing itself
succeeded (ai-sharing `52f7b1bf8`, `contexts.history` entry
`publication-878ed16f`), the Worker just never heard it.
