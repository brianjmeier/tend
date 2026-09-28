# Chat surface: what the arc left for v2

The conversation surface shipped through S1–S11 of
[`docs/chat-surface-plan.md`](../../docs/chat-surface-plan.md); its rulings are
in [`docs/chat-surface-decisions.md`](../../docs/chat-surface-decisions.md).
Both docs name a "v2 backlog" (D4, D7, S11 deferrals) with no ticket IDs, so
the Backlog Stack could not rank it. Opened 2026-09-09 under LD-06 to make it
rankable.

The one item that couples the chat to Brian's setup — his four
delegation-heavy contexts stayed on terminals because they read pi session
files — is owned by [SDK-01](../sdk-generality/issues/01-await-and-spawn-key.md).
CH-01 is the public composition seam that CFG-01 builds on. Everything else is
polish that the M0 sign-off never saw and nothing depends on.

| Ticket | Type | Status |
| --- | --- | --- |
| [CH-01 — Promote the chat components to the kit with pins](issues/01-kit-promotion.md) | task | ready-for-agent |
| [CH-02 — Drain an in-flight turn on daemon shutdown](issues/02-drain-on-shutdown.md) | task | ready-for-agent |
| [CH-03 — Fork and branch tree in the transcript](issues/03-fork-tree-ui.md) | task | ready-for-agent |
| [CH-04 — Extension surfaces in the transcript: widgets, highlighting, bash](issues/04-extension-surfaces.md) | task | needs-triage |
| [CH-05 — Floating chat windows](issues/05-floating-windows.md) | task | needs-triage |
| [CH-06 — Remove a queued prompt](issues/06-queue-removal.md) | task | needs-info |
| [CH-07 — Print a skill load as its own trace, not a file read](issues/07-skill-trace.md) | task | done |
| [CH-08 — An attachment sent during a run is queued, not refused](issues/08-attachment-during-run-queues.md) | bug | done |

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [CH-09 — The sidebar "+" starts a conversation on a non-pi station](issues/09-station-plus-starts-conversation.md) | done (PR #282) |
| [CH-10 — An open conversation paints new replies after a daemon restart](issues/10-replies-paint-after-daemon-restart.md) | ready-for-agent |
