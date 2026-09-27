# WC-11 — A Worker's tool call in flight across a daemon restart wedges the session

ID: WC-11
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-19
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: L
Model: Opus 5.5
Effort: xhigh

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

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **ready-for-agent**.
Ranked **#37 (P1)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · xhigh effort — Daemon restart/session lifecycle and tool-call protocol recovery, cross-package (pi adapter + daemon action registry + session revive/abort) with an unwritten acceptance contract — squarely daemon-lifecycle/protocol work per the rubric.

Definition gaps:

- No acceptance-criteria checklist at all — the ticket has only Problem/Outcome/Comments, no `## Acceptance criteria` section, so there is nothing an agent could tick off as 'done' without first writing the criteria itself.
- 'ends that call visibly... the turn continues, and mail delivers as usual' names no test or API shape (what tool-result payload, which action-registry hook) — an implementer has real scope-defining work to do before coding.

Proposed acceptance criteria:

- [ ] A pending in-flight action call surviving a daemon restart (or channel loss) resolves within one revive with a tool result naming the restart and, where applicable, the safe re-read step (e.g. 'call again with the same askId').
- [ ] `sessions.revive` on a session with a pending call starts a process and closes that call with the restart result before the first new turn; `sessions.abort` on a session with no process clears the recorded in-flight call without erroring.
- [ ] A test pins the WC-07/WC-11 scenario directly: an action call in flight, a daemon restart, and the session receiving a result rather than silence.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
