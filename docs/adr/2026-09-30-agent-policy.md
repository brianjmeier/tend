# Agent policy: one daemon seam decides what a conversation runs on

Date: 2026-09-30

Status: accepted — Brian's rulings of 2026-09-30 on the agent-policy design
(Tend-wide default program/model/effort, per-station override, fallback on
usage exhaustion, accounts, worker messaging).

## Context

Which agent a conversation runs on was decided in three places: the station's
authored `machine.agent`, a model-only `ContextDefaults.model` applied only
when the conversation ran the declared agent, and literals in station code
(Brian's setup pinned `claudeCode({ model: "claude-opus-5-5", effort:
"medium" })` in two files). Nothing noticed a usage limit, nothing could move a
conversation to another program or account when one bit, and an account was
not a word Tend knew.

`docs/architecture.md` says settings are the shell's truth, never the
daemon's. That sentence is about appearance, the contexts directory and the
heartbeat. Resolution happens on the daemon that spawns — dev-brian for
Workers — which cannot read the Mac shell's `settings.json`. The policy
therefore follows the `ContextDefaults` precedent instead: daemon-owned, in
the state document, per hosting daemon.

## Decision

1. **One seam.** `apps/daemon/src/conversations/agent-policy.ts` is the only
   code that decides what a conversation runs on: `resolveAgentChoice` and
   `nextFallback`, pure, tested without I/O. Its callers are conversation
   spawn, the start picker's binding, and the fallback in the conversation
   host. Nothing in the renderer or in station code resolves anything; the UI
   renders one daemon-provided view model.

2. **The words.** `packages/tend` exports `AgentChoice { program, model?,
   effort?, account? }`, `AgentOverride = Partial<AgentChoice>` and
   `UsageLimit { window, resetsAt?, utilization?, exhausted, detail }`. The
   state document holds `agents: AgentPolicyRecord { default?, fallback?,
   handoff? }`, `ContextDefaults.agent: AgentOverride` beside the model the ★
   draws, and `ConversationConfigured.account`, replayed at every revive
   (schema rung 8 → 9, which rewrites nothing). The station override stays in
   the document; the board snapshot's shape is unchanged. A program that takes
   the model or effort only on its command line receives them as
   `AgentLaunchInput.wear`; Claude Code puts them on its argv over its own
   options.

3. **Precedence at spawn.** explicit per-spawn choice > station override >
   Tend global default > the station's authored `machine.agent`. A layer that
   names another program discards the model, effort and account the lower
   layers gave — a model belongs to a program. A layer on the same program, or
   naming none, refines what stands. A resolved program the station's machine
   does not offer is refused with the station's name.

4. **Fallback.** The ladder is ordered `AgentChoice`s. Exhaustion is keyed by
   `(program, account)`: `nextFallback` answers the first rung on another key
   that is not exhausted at the ledger's instant; a mark with `resetsAt` lifts
   at that instant, one without holds until cleared. **No switch back
   mid-conversation**: a conversation that moved stays moved; new spawns
   re-resolve, and an exhausted key is skipped until it resets.

5. **The handoff is a strategy the user can supply.** How the target starts
   is not daemon logic. `packages/tend` exports `HandoffStrategy { id,
   handOff(input, operations): Promise<"moved" | "stayed"> }` in plain
   async/await. `input` carries the source (with `isExhausted`), the target,
   the carried conversation (row count and the history file), the prompt whose
   turn failed, and the limit that triggered it. `operations` is the whole
   reach: prompt the source, hand the carried conversation to the target,
   prompt the target, compact the target, write and read a file in the
   conversation's state directory. The daemon calls it on a usage **warning**
   as well as on exhaustion, so a strategy can still use a source that has
   capacity (for example, ask it to write what matters to a file and hand the
   target that file). `AgentPolicyRecord.handoff` names the strategy by id.
   The default, exported as `compactOnTarget`, stays on a warning; on
   exhaustion it hands the conversation to the target with "Acknowledge with
   one word.", compacts the target (the exhausted source cannot compact: that
   is a model call), then re-sends the failed prompt. Two large calls, then
   small turns. A station supplies its own strategies as code, like every
   other section: `defineStation({ handoffs: [strategy] })`. When a limit
   arrives the daemon reads the strategies of its running stations (never a
   session-owned one) and runs the one the document names; an id no running
   station supplies leaves the conversation where it is, with a note on the
   lane. The id `compact-on-target` is Tend's own.

6. **Exhaustion acts only on structured frames** (the determinism ruling: no
   prose matching of error notes).
   - Codex — recorded (rollout, 2026-09-10): the turn's `task_complete` with
     `error.codex_error_info: "usage_limit_exceeded"`, and `token_count
     .rate_limits.primary: { used_percent: 100.0, window_minutes: 10080,
     resets_at: 1789467500 }`. `used_percent >= 100` or that error info is
     exhausted.
   - Claude Code — `rate_limit_event.rate_limit_info.status: "rejected"` is
     treated as exhausted, with `rateLimitType` as the window and `resetsAt`.
     **UNVERIFIED**: only `"allowed_warning"` is recorded; `"rejected"` is the
     documented exhausted value. A warning is shown and handed to the
     strategy, never acted on by the daemon itself.

7. **Accounts.** An account is a field of `AgentChoice`, handed to the
   program as an environment overlay (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) in the
   derived slot; no adapter learns the word. They are managed in Settings ›
   Agents only this round. A Codex shadow home must be proven to resume a
   thread before it is relied on; until then a Codex account fallback is a
   handoff like Claude's.

8. **Where the default lives.** Each hosting daemon's document; the
   `agents.configure` write is fanned out to every reachable machine, like
   credentials, so resolution stays where the spawn is.

9. **Messaging.** Any worker can message any worker or session on any
   station on the **same daemon**, both ways; mail (`sessions.send`) already
   reaches every session on the daemon, and steering becomes a delivery of
   that one verb. Cross-machine messaging is out of scope.

10. **`stations.models` is agent base reach.** A session reads its own
    station's model catalogue without a grant, so it can choose a model or
    name a fallback (amendment to `2026-09-27-generic-session-grants.md`).

## Consequences

- One function decides; a new layer or rule changes one test table.
- The authored `machine.agent` is the last resort, not the rule: the model and
  effort literals in station code become unnecessary and are removed from
  Brian's setup after the daemon side ships.
- The handoff strategy is SDK surface. Its operations are the contract the
  daemon owes; a new operation is an SDK change.
- The daemon must stand the target before the strategy's first target
  operation and must treat a strategy that never hands the carried
  conversation over as its own choice.
- The Claude exhausted frame must be recorded before the Claude trigger is
  trusted.
