# Support agent programs beyond Pi

Brian's direction, 2026-08-25: let Claude Code, OpenCode, Codex and other agent
programs participate in Tend through the CLI. Deferred at the time: "not now,
not a priority". No new priority assigned during cleanup.

## What remains

Choose a first additional agent program and its integration depth: an ordinary
terminal session using the credentialed CLI, or a conversation adapter for
Tend's chat surface. The public `AgentProgram` interface exists; that alone
does not prove a non-Pi program speaks the conversation protocol.

## Already shipped

The credentialed CLI and the single Pi `tend {command, input}` tool shipped
on 2026-08-25. They supersede rebuild issue 20's choice between eager,
meta-tool and hybrid discovery. Reopen that choice only for a new need.

Current source checked during cleanup:

- [CLI](../../apps/cli/src/cli.ts) and [CLI documentation](../../docs/cli.md).
- [Pi tool adapter](../../apps/daemon/src/agents/pi-extension.ts).
- [AgentProgram interface](../../packages/tend/src/index.ts) and
  [shipped Pi program](../../packages/tend/src/agents.ts).

## Tickets

- [AG-01 — Support a first agent program beyond Pi](issues/01-first-non-pi-agent.md)
- [AG-03 — Pick the agent program when a session starts](issues/03-pick-agent-at-start.md)
- [AG-04 — A revive refusal names the real cause](issues/04-revive-refusal-names-the-real-cause.md)

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [AG-02 — Run the Workers station on any program the menu offers](issues/02-workers-on-any-program.md) | done (PR #282) |
