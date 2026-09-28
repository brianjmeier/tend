# SDK generality: "you can build your workflow inside Tend"

Brian's law, 2026-09-09: the SDK is the product. It must be simple, minimal
and generic enough that everything is possible and users never keep needing
more from it. AGENTS.md's form of the same law: Tend renders workflows and
never defines one; no workflow concept earns a Tend code path.

The 2026-09-10 SDK audit ([research record](../research/2026-09-09-core-stability-audit.md)
§7, scout report in the session scratchpad) found the write surface largely
generic and three layers that are not:

- **Pi-shaped on the public surface.** Seven of 25 catalogue entries carry
  pi's vocabulary (`fork` entry ids, `respond`'s three dialog shapes,
  `configure`'s model/thinkingLevel/compact, `agentInfo`, the glance's
  thinkingLevel and contextPercent), and the daemon probes every agent for
  pi commands, so `AgentProgram` looks pluggable but only pi satisfies it.
- **Workflow-shaped in core.** `LifeState` carries queued/returned/broken/
  lost, the workers workflow's stage words. (The audit also named `InboxKind`
  and the inbox target's `desk`. There is no Inbox on main, and those go with
  its residue: see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).)
- **Brian-shaped.** Protocol, daemon and renderer all parse the
  `worker:<slot> · goal` name; tool descriptions served to every agent use
  `{"context": "prs", "board": "pr:3075"}` as their example.

And four missing generics that forced his contexts past the SDK: no await on
a conversation's progress (so four contexts read pi session files), no spawn
idempotency key (so the join key rides in the display name), no durable
per-context store (four hand-rolled), no validate read (the builder duplicates
the daemon's compiler).

Every ticket below states the interface change as code. Those are the
product requirements; implementations may vary, the types may not without a
ruling. Each change ships with its wire decoder, tool-catalogue entry,
`tend/testing` support, and a migration for persisted data where a shape
moves. The catalogue size after this set: 24 entries (spawn absorbs fork,
agentInfo folds into transcript, store adds three, validate adds one).

Exemplary and untouched: opaque draws end to end, `present(ctx)`, mail, `Terminal` with its two adapters, the action schema and
`access`, lifecycle hooks, `manage`, `contexts.load` receipts, board ops.

| Ticket | Type | Status |
| --- | --- | --- |
| [SDK-01 — Await a conversation's progress, and an idempotent spawn key](issues/01-await-and-spawn-key.md) | task | ready-for-agent |
| [SDK-02 — Conversation verbs opaque to the program](issues/02-opaque-conversation-verbs.md) | task | ready-for-agent |
| [SDK-03 — AgentProgram is pluggable: the transport contract](issues/03-agent-program-transport.md) | task | ready-for-agent |
| [SDK-04 — Life marks carry a tone and a word, not workflow words](issues/04-life-marks.md) | task | ready-for-agent |
| [SDK-05 — Names are authored text: delete the join-key parser and the personal examples](issues/05-names-are-text.md) | task | ready-for-agent |
| [SDK-06 — A durable per-context store](issues/06-context-store.md) | task | ready-for-agent |
| [SDK-07 — A validate read for context source](issues/07-validate-read.md) | task | ready-for-agent |
| [SDK-08 — A durable request from one context to another](issues/08-inter-context-requests.md) | task | done |
| [SDK-09 — Board-authoring verbs in the kit](issues/09-board-authoring-verbs.md) | task | done |
| [SDK-10 — What belongs to Tend's core, not to a user's configuration](issues/10-core-not-user-config.md) | task | needs-triage |

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [SDK-14 — Clean up the records a provider keeps after Tend is done with them](issues/14-provider-record-cleanup.md) | needs-triage |
