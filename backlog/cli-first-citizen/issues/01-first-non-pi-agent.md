# AG-01 — Support a first agent program beyond Pi

ID: AG-01
Status: in-progress — PR #282
Type: task
Priority: P0, Lane 0 (Brian, 2026-09-16); no longer excluded (2026-09-23)
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

The CLI is credentialed and Pi uses one Tend tool, but the retained goal of supporting Claude Code, OpenCode or Codex has no selected first integration.

## Outcome

One chosen non-Pi agent can perform a useful end-to-end Tend workflow through the same authorized operations available to other agents.

## Acceptance criteria

- [x] Select and document the first program and whether this integration uses a terminal session or the conversation surface. (Claude Code first, then Codex, then OpenCode, all on the conversation surface through SDK-03; see the sections below.)
- [ ] Demonstrate the selected program discovering and invoking permitted Tend operations in an isolated session. (Owed per program on a real binary; the commands are under *The live run*.)
- [ ] Verify that an out-of-scope operation is refused and authorship is stamped correctly. (Same run.)
- [x] Document setup and the supported session lifecycle, including any conversation limitations. ([Claude Code](../../../docs/agents/claude-code.md), [Codex](../../../docs/agents/codex.md), [OpenCode](../../../docs/agents/opencode.md), and [Providers](../../../docs/agents/providers.md) for the menu, availability and switching.)

## Claude Code

- **Ships in [PR #282](https://github.com/brianjmeier/tend/pull/282)** (from #239): `claudeCode()` in `tend/agents`, `packages/tend/src/claude-code-transport.ts`, over `claude -p --input-format stream-json`. It runs on the person's own home and login; Tend's guidance reaches it only through `--append-system-prompt-file` for that process. Approvals, `AskUserQuestion` (several questions answered separately) and MCP elicitations are Tend requests. Availability says only installed or not: `claude auth status` writes into the person's Claude home, so Tend never runs it.
- **Page:** [docs/agents/claude-code.md](../../../docs/agents/claude-code.md).
- **Recordings:** the fixtures (`claude-code-transport.fixtures.ts`) are recorded from the installed 2.1.273 binary. The `elicitation` control request is written from the Agent SDK's typings, not recorded.

## Codex

- **Ships in [PR #282](https://github.com/brianjmeier/tend/pull/282)** (from #241): `codex()` in `tend/agents`, `packages/tend/src/codex-transport.ts`, over `codex app-server`. It runs on the person's own home; Tend's guidance is the thread's `developerInstructions`, after the person's own configured `developer_instructions` (read with `config/read`), which the override would otherwise replace. Approvals, `item/tool/requestUserInput`, `item/permissions/requestApproval` and MCP elicitations are Tend requests; settings apply from the next turn and say so. Availability says installed or not installed: `codex login status` writes into `CODEX_HOME` on every run, so it is not run.
- **Page:** [docs/agents/codex.md](../../../docs/agents/codex.md).
- **Recordings:** none. Every frame is written from `codex-rs/app-server-protocol` and labelled so; a recording of a real `codex app-server` is owed.

## OpenCode

- **Ships in [PR #282](https://github.com/brianjmeier/tend/pull/282)** (from #242): `opencode()` in `tend/agents`, `packages/tend/src/opencode-transport.ts`, over `opencode acp`. It runs on the person's own home and database; Tend's guidance rides the launch's `OPENCODE_CONFIG_CONTENT` layer. Permissions are Tend requests. It has no status command, so availability says installed or not installed. Empty at rest until revived; the probe's inactive session rows are [SDK-14](../../sdk-generality/issues/14-provider-record-cleanup.md).
- **Page:** [docs/agents/opencode.md](../../../docs/agents/opencode.md).
- **Recordings:** from the 1.18.31 binary, driven through the adapter against a fake model provider. A recording against a real model provider is owed.

## The live run (criteria 2–3, for Brian)

On a build with PR #282, in a context where the program is signed in:
switch a conversation to it from the Provider menu; ask it to run `tend
tools`, then `tend call board.read --input '{"board":"plan"}'` (permitted),
then `tend call sessions.kill --input '{"id":"<a session in another
context>"}'` (must be refused with a sentence); then `tend send <session>
hi` and confirm the recipient's mail names this conversation as its author.
Repeat for Claude Code, Codex and OpenCode.

## Open questions / prerequisites

Brian removed non-Pi support from the delivery during the full sweep, then
made it Lane 0 P0 work on 2026-09-16 (Claude Code, Codex, OpenCode, in that
order). The exclusion was lifted on 2026-09-23 with PR #282, which carries
SDK-03 and all three adapters. Still open, on the PR: choosing a program at
spawn time, and moving a switched conversation into a context whose single
`agent` differs.

## Evidence

The CLI and single Pi tool shipped August 25; discovery-interface research is superseded, not a dependency.

## Comments

2026-09-16 — Claude Code is the first program (Brian's order: Claude Code, Codex,
OpenCode), on the conversation surface, through the SDK-03 transport:
`claudeCode()` in `tend/agents` (`packages/tend/src/claude-code-transport.ts`),
on `claude/agent-claude-code` stacked on `claude/sdk-03-agent-transport`. Its
approvals are Tend requests (`--permission-prompt-tool stdio`), its transcript is
its own file under `<stateDir>/claude` read at rest and at every settle
(`liveHistory: "transcript"`, a small addition to `ChildTransport`), its tools are
the credentialed `tend` CLI named in a guidance file appended to its system
prompt. Fixtures are recorded from the installed 2.1.273 binary
(`claude-code-transport.fixtures.ts`); the acceptance suite runs the whole surface
against a deterministic Claude Code (`tests/acceptance/agents/fake-claude.ts`).
Setup and limits: `docs/agents/claude-code.md`. Several-question asks now ride
one Tend `questions` group, each question answered on its own. Open for Brian,
in the PR: the state-directory home (design §9.4), `--bare` as an option rather
than the default, and the discovery/refusal demonstration against the live
binary, which needs a Tend daemon beside a signed-in `claude`.

2026-09-16 — Review of the Claude Code commit (eight findings) fixed on the same branch;
the decisions are design §9.43–§9.50: `decode` reads no clock and the dead
`request_user_dialog` branch is gone; a control request the adapter does not serve is
refused at once through `decode`'s new `reply` and printed, never left blocking; `args`
pass through as supplied, the provider's own permission flags included; the tapes say
what they hold, with two recordings added (approvals with verdicts, a denial and a
subagent's ask; `--resume` keeping the session); the acceptance row names the real
transcript file; a settle re-read past the budget is said on the card; the Permissions
menu offers the provider's own modes. Open for Brian: `reply` on the interface (§9.44), a
frame kind for a conversation's read failure (§9.49), a settings-file `defaultMode` that
bypasses (§9.50).

2026-09-16 — Codex is the second program beyond pi (AG-02, Brian's order), on the
conversation surface through the same transport: `codex()` in `tend/agents`
(`packages/tend/src/codex-transport.ts`), on `claude/agent-codex` stacked on
`claude/agent-claude-code`. It speaks `codex app-server` — JSON-RPC over stdio, one object
per line, no `"jsonrpc"` field, so `ndjson` framing carries it and no second framing landed.
Its approvals (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`,
`item/tool/requestUserInput`) are Tend requests answered on the server's own id; a request
it does not serve is refused with a JSON-RPC error and printed; its identity is a thread id
and a rollout under `<stateDir>/codex`, read at rest; a standing child is re-read through
`thread/read`. The one seam change: `encode` is handed the memo and the record's `resume`
as read-only context (design §9.49). **No `codex` binary was on the path**: the fixtures
(`codex-transport.fixtures.ts`) are written from the protocol's Rust sources and say so; the
acceptance suite runs the whole surface against a deterministic Codex
(`tests/acceptance/agents/fake-codex.ts`). Setup, limits and what only a recording can
settle: `docs/agents/codex.md`. Decisions for Brian: design §9.49–§9.55.

2026-09-16 — Review of the Codex commit (six findings) fixed on the same branch; the decisions
are design §9.56–§9.61: Tend states the approval policy on the thread start and on every turn
(a reported `never` is put back on the launch's), `args` is read the way clap reads it (attached
short values included), the memo keeps a file change's kind and path and never its diff, the
resting read drops a closed list of the program's own tags, the acceptance row asserts an empty
palette as empty, and the three adapters share `transport-helpers.ts`. Open for Brian: a default
sandbox stated the same way as the policy (§9.56).

2026-09-16 — OpenCode is the fourth program, on `claude/agent-opencode` stacked on
`claude/agent-claude-code`: `opencode()` in `tend/agents`
(`packages/tend/src/opencode-transport.ts`), over `opencode acp` — the Agent Client
Protocol, JSON-RPC one object per line on stdio, the ndjson framing the daemon already
owns, so no second framing and no service arm (design §9.49). Its permissions are Tend
requests whose verdicts are its own options; its session is opened by the client in the
handshake, so `encode` is now handed the program's last `resume` (§9.50); it keeps its
sessions in a database, so it declares `liveHistory: "events"` — the fold's items are the
record, the daemon puts the person's own prompt on the transcript, and a resting card is
empty until the revive's replay (§9.51–§9.52). Fixtures are recorded from the 1.18.31
binary driven through the adapter's own encode/decode against a fake model provider
(`opencode-transport.fixtures.ts`); the acceptance suite runs the whole surface against a
deterministic OpenCode (`tests/acceptance/agents/fake-opencode.ts`). Setup and limits:
`docs/agents/opencode.md`. Open for Brian, in the PR: empty at rest (§9.55), the shared
home (§9.56), the lost-session fallback (§9.57), the fake-model fixtures (§9.58).

2026-09-16 — Review of the OpenCode commit (six findings) fixed on the same branch; the
decisions are design §9.59–§9.61: a cancel answers a standing permission exactly once in
either order of its two answers (the acceptance suite now aborts a turn while one stands);
the three notifications 1.18.31 never emits are no longer read; the bypass flags are pinned
to the binary's source; `OPENCODE_CONFIG_CONTENT`'s merge is read from that source. Open for
Brian: the probe that writes a session (§9.59), and a tape on the daily driver showing the
home's `ask` rule firing with the layer set (§9.60).

2026-09-23 — No longer excluded. `decisions.md`, `success.md`, `sweep.md`,
`implementation-passes.md`, `README.md` and Lane D in `launch-priorities.md`
now say so. The ticket is split into one section per program above, each
pointing at PR #282, which aggregates #231 (SDK-03), #233, #239, #241 and
#242. One fact in the 2026-09-16 comments is superseded: the private
`<stateDir>/claude` home. Every program now runs on the person's own home
(Brian, 2026-09-20).

## Sweep implementation guidance

> *This was generated by AI during triage.*

Apply the [delivery contract and product decisions](../../sweep.md) and the
[implementation passes](../../implementation-passes.md). The
[research brief](../../research/2026-09-05-workflows-configuration.md) supplies current evidence,
recommended ownership, failure/recovery behavior and meaningful verification.
Product choices explicitly marked pending remain unresolved; technical proposals
are engineering starting points. Existing tests do not verify unbuilt features.
