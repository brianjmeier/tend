# CS-14 — A remote spawn or revive waits for the agent to stand, not five seconds

ID: CS-14
Status: done
Type: bug
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

`sessions.spawn` for a station held on dev-brian answers
`500 {"error":{"message":"The machine \"brian_theoai_ai@dev-brian\" is unreachable."}}` after
exactly 5.0 s — every time, link up or down — while the remote daemon goes on to stand the
session (it appears on the board a minute later). A replay of the same invocation id answers the
same 500. Seen during the alpha.45 QA (2026-09-21 20:27Z: `ms 5012`, then `QA replay probe` on
the board).

## Root cause

`apps/daemon/src/machines/remote-routing.ts` forwards `sessions.spawn` (context-addressed) and
`sessions.revive` (session-addressed) with the channel's flat five-second unary deadline. Standing
a conversation on the devbox runs `nix develop`, launches pi and probes it — the probe alone is
bounded at `PROBE_TIMEOUT_MS` (120 s). The same slowness was already recognised for actions
(`ACTION_FORWARD_DEADLINE_MS`, "stands a conversation whose agent may evaluate a Nix dev shell
before it answers the probe") and for compaction, but not for the two verbs that stand a
conversation directly. The remote finishes; the local daemon has already reported the machine
unreachable and retained nothing.

## Outcome

A forwarded spawn or revive waits as long as the hosting daemon may take to stand the agent
(the probe bound plus the forward margin) before it calls the machine unreachable; the answer the
person or agent hears is the session, or the hosting daemon's own refusal.

## Acceptance criteria

- [x] `sessions.spawn` and `sessions.revive` forward with `CONVERSATION_START_FORWARD_DEADLINE_MS`
  = `PROBE_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS`; the routing test pins both deadlines.
- [x] A remote spawn over the socket on alpha.46 answers the session, not "unreachable".

## Comments

- 2026-09-21 — Filed and fixed the same evening; verified on alpha.46.
