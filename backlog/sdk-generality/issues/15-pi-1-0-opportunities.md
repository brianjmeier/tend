# SDK-15 — What Pi 1.0 could give Tend: per-feature proposals and verdicts

ID: SDK-15
Status: needs-triage
Type: research
Priority: unprioritized
Created: 2026-10-01
Blocked by: the port of Brian's custom Pi core to 1.0 (another session owns it; nothing here installs or changes Pi)
Spec: [SDK generality](../spec.md)

## Problem

Pi 1.0 shipped on 2026-10-01 ([announcement](https://earendil.com/posts/pi-1-0/),
`@earendil-works/pi-coding-agent@1.0.0`, source at `earendil-works/pi` commit
`7fbbd5f4`). Tend speaks to Pi through `packages/tend/src/pi-transport.ts` in
`--mode rpc` and reaches into it with the materialized extension in
`apps/daemon/src/agents/pi-extension.ts`. The `pi` on this machine is 0.85.1.
Six things are new, and each one touches a seam Tend already owns. This ticket
says, feature by feature, what the feature is (from the release notes, docs and
source), what Tend could do with it, which module would own it, what Brian
would see, what it costs, and a verdict — under the law: Tend renders the
workflow and never defines one, one SDK for people and agents, personal
choices live in setup configuration and never in core.

One finding is a defect, not an opportunity, and comes first.

## 0. Pi 1.0 writes system messages into the session file; Tend's decoder prints them as a row

**What Pi does now.** Since 0.99 the first request of a session persists a
`role: "system"` message carrying every prompt section and tool declaration,
and later prompt or tool changes persist as further system messages that patch
`sections` by name and list `toolsAdded` / `toolsRemoved`
(`packages/coding-agent/docs/session-format.md`, "System messages carry the
prompt and tool loadout"). A compaction entry now carries a `systemMessage`
checkpoint too.

**What Tend does with it today.** `itemOfMessage` in `pi-transport.ts` has no
`system` case. The default branch prints any unknown role as a note:
`textOf(message.content) || JSON.stringify(message)` — and a system message's
`content` is `""`, so the whole sections object and every tool schema would be
stringified into the first row of every conversation, and again each time Tend
re-registers its tool after a move. Confirmed by reading
`packages/tend/src/pi-transport.ts` lines 589–594; not yet reproduced against
a 1.0 child because none is installed here.

**Do now.** Add a `system` case that yields nothing for the first system
message and a short note ("tools changed: +sessions.send, −board.read") for a
delta, so a reach change after a move is visible in the transcript as Tend's
own row. Owner: `packages/tend/src/pi-transport.ts` (decode) with a fixture in
`pi-transport.test.ts` built from the session-format example lines. Cost: an
hour. The compaction entry's `systemMessage` field is already ignored.

## 1. Codemode — scripts that call tools, MCP servers, classifiers and image models

**What it is.** A built-in `codemode` tool runs model-written JavaScript in a
QuickJS sandbox. The script calls every reachable tool as `tools.<name>(args)`
in parallel, filters results, and only what it returns reaches the model
(`docs/codemode.md`). It also carries `searchTools()`, `describeTool()`,
`describeNamespace()`, `store()`/`load()` (persisted as a `codemode-store`
session entry), `models.classify()` for Jev classifier models (typed
`choice` / `score` / `bool` questions over a JSON `state`, answered with
probabilities) and, new in 1.0, `models.generateImages()`. MCP servers come
from `mcp.json` or `pi.registerMcpServer(name, config)` and default to
`codemode` exposure: callable from scripts, not declared to the model. 1.0 cut
the prompt cost: with default tools and codemode active a GPT-5.6 request went
from about 5,300 to 3,300 tokens (CHANGELOG 1.0.0). Enabled with
`defaultTools: ["+codemode"]` or automatically when an MCP server connects.

**What Tend could do.**

- *Serve Tend's catalogue as a namespace.* Today the extension registers one
  tool, `tend`, whose description is the entire catalogue in prose with every
  input schema (`singleToolFor`, `pi-extension.ts:255`). Under 1.0 the same
  catalogue can be registered as one tool per procedure in a
  `namespace: { name: "tend", description, instructions }`; a script then runs
  `await Promise.all(ids.map(id => tools.tend__sessions_read({ id })))` and
  returns one line. The daemon still decides reach per session credential —
  exposure changes how the model reads the catalogue, never what it may call.
  Owner: `apps/daemon/src/agents/pi-extension.ts`; the catalogue itself
  (`packages/tend/src/catalogue.ts`) is untouched. Brian sees: fewer
  tool-call rows in long Worker transcripts, one codemode row with its script
  instead. Cost: a day, plus a measurement of the current `tend` description's
  token weight on a Workers session before deciding (unmeasured today).
- *Tend as an MCP server (AL-05).* 1.0's native MCP gives AL-05 a Pi route
  that needs no Pi-specific tool shape: the materialized extension would call
  `pi.registerMcpServer("tend", { command: <stdio bridge>, exposure: "codemode" })`
  and re-register on an owner move, exactly as it re-registers the tool
  today. The same stdio bridge serves Claude Code, Codex and OpenCode. This
  is AL-05's own work; it only records that Pi now takes the same server.
- *Jev classifiers from station code.* Brian's 2026-09-18 ruling allows a
  model to answer a typed judgment over unstructured input, never to choose a
  verb. `models.classify()` is exactly that shape, with probabilities a station
  can threshold deterministically ("is this review comment a blocker?",
  "does this worker report say it is stuck?"). It is reachable only from an
  agent's codemode script, so it is a setup choice (a station's skill or
  the Day assistant's prompt), not a core path. Nothing in Tend core.
- *Image models.* No use in Tend: boards draw their own shapes.

**Verdict.** Namespace registration: **later**, after the port lands and the
description is measured. MCP route: **folds into AL-05** (do there). Jev:
**setup only, no core work**. Images: **no**.

Unconfirmed: that the built-in `codemode` and `tool-search` extensions load
under `--mode rpc` the same way they do interactively. `main.ts` disables
them only under `--no-extensions`; nothing read says RPC is different, but it
was not run.

## 2. Virtual models — `pi.registerVirtualModel()`

**What it is.** An extension registers a catalogue entry (`provider/id`) that
owns no provider. Before every request Pi calls its
`route(request, ctx)` and dispatches to the physical `{ model, thinkingLevel }`
it returns, with optional JSON `state` kept on the session branch. `request`
carries `reason` (`user` | `continuation` | `retry` | `direct`), `previous`
(the physical model of the last successful response), `failed` (on a retry:
the failed message with `stopReason` and `errorMessage`), the full `messages`
and `state`. The selection is recorded in `model_change` entries; each
assistant message records the physical `provider` / `model` it came from. The
footer shows `auto • high → gpt-5.6-luna • medium`; `/session` lists cost per
physical model. Experimental (`docs/virtual-models.md`; example
`examples/extensions/jev-router.ts` plans on a strong model chosen by a Jev
classifier and moves to a cheap one after the first edit).

**What Tend could do.** Tend's agent policy
(`apps/daemon/src/conversations/agent-policy.ts`,
`docs/adr/2026-09-30-agent-policy.md`) resolves one
`(program, model, effort, account)` per conversation and walks the fallback
ladder across programs and accounts when usage is spent, with a handoff. A
virtual model routes *inside one Pi process, per request* — a different
seam, and complementary:

- A router is setup configuration: Brian's setup registers
  `router/auto` (kimi-k3 for continuation, Opus for the first request of a
  user turn, or by Jev) as an extension in his Pi config, and names it in
  `agent-policy.json` like any model. Tend's `model` setting already takes
  `provider/modelId` and `get_available_models` lists virtual models like any
  other, so **no core change is needed to select one**. That honours "no
  personal config in core".
- The one core gap: Tend shows the selection, not the dispatch. The decoder
  already reads each assistant message; adding the physical
  `provider/model` to the item's detail and the glance's status chip ("on
  kimi-k3") is the whole change. Owner: `packages/tend/src/pi-transport.ts`
  and the conversation glance. Brian sees the model that actually answered,
  per turn.
- Not for Tend: moving the usage ladder into a router. The ladder crosses
  programs and accounts, and the handoff is a user-written strategy; a router
  cannot start Claude Code.

**Cost.** Half a day for the dispatch chip; the router itself is Brian's to
write in his setup. **Verdict: later** (after the port), and the router is
**setup, never core**.

## 3. Deferred tool loading — `exposure: "deferred"` and `tool_search`

**What it is.** `registerTool` takes `exposure`: `direct` (declared and
callable), `model-only`, `codemode` (callable from scripts, listed by the
codemode tool, not declared), `deferred` (not listed anywhere; `tool_search`
finds it and declares it for the next request) and `hidden` (the only way to
withdraw a tool, since tools cannot be unregistered). `tool_search` takes
`{ query, limit? }`, ranks by BM25 over the name, description, schema
property names and namespace text (`src/extensions/tool-search/tool.ts`), and
the tools it loads are recorded in the transcript as a system delta and stay
declared on that branch — 1.0 fixed their being dropped on resume and
`/reload`. A tool that orchestrates others can rewrite what the model sees
through `prepareLoadout()` (`docs/extensions.md`, "Tool exposure").

**What Tend could do.** Tend's reach is one tool whose description grows with
every station action the session may call; every turn pays for all of it.
With exposure, the direct reach (draw own card, send mail, archive self, read
own station) stays `direct`, and station actions become `deferred` tools in
the `tend` namespace found by `tool_search` ("review a pull request" finds
`tend__prs_review`). The grant does not move: the daemon still scopes the
list per credential, and "everything the UI can do, agents can do; Brian
picks per agent" stays the rule — exposure is only how far down the model
reads. A move re-registers changed tools and marks withdrawn ones `hidden`,
and 1.0 persists that as a system delta, so the cached prefix survives.

Risk worth naming: a model does not search for a hand it does not know it
has. The namespace description must say what the station's actions are for,
in one line, or the agent will reach for `bash` and `curl --unix-socket`.

**Owner.** `apps/daemon/src/agents/pi-extension.ts` (registration and the
move re-registration), with the per-tool shape derived from the one
catalogue. Brian sees: nothing new, until the first Worker that finds a
station action by searching for it. **Cost.** Two days including the fixture
tests; **measure first** — the current description's token weight is unknown.
**Verdict: later**, decided by the measurement, and together with §1's
namespace registration since they share the per-tool shape.

## 4. Cache warming — `cacheWarming: "off" | "streaming" | "idle"`

**What it is.** Pi keeps a provider prompt cache alive by re-sending the last
request before the cache lifetime ends: a cache read of the prompt plus one
output token (`src/core/cache-warmer.ts`). It fires only when the model
declares a `promptCache` lifetime (Anthropic models do; a proxy model such as
`litellm/modal/us/kimi-k3` needs a `modelOverrides.promptCache` entry) and the
expected saving is at least $0.05. `streaming` (default) refreshes between
model calls of one agent run, for at most an hour; `idle` also refreshes
between runs, for at most 30 minutes after the agent settles. The setting is
global only. Each refresh counts toward session totals, enters no model
context, and is appended as an entry (`entry_appended`) — Tend's decoder
skips unknown entry types, so the transcript is unaffected. An extension may
answer `cache_warming_decision` with `{ action: "warm" | "stop" }` per refresh.

**What Tend could do.** Tend's economy for a conversation nobody is at is the
opposite: rest it, revive it, compact when it is worth it
(`examples/stations/brian/lib/cold-compaction.ts`, the fallback's
`compactFromPercent`). Idle warming spends money so the next turn is cheap —
sensible only when a next turn is coming soon, which Pi cannot know and Tend
can: the Day knows whether Brian is at the desk and which session he is
looking at ("attention, not presence"). So:

- `streaming` stays on. A Worker whose tool call takes six minutes loses an
  Anthropic cache today; streaming warming keeps it. No Tend work.
- `idle` is worth it only through the decision event: the materialized
  extension answers `cache_warming_decision` with `stop` when the session is
  about to rest or nobody is looking, and `warm` while a person has the
  conversation on screen. "A person is looking at this session" is a fact
  Tend already has for the desk; it is not a workflow concept. Owner:
  `apps/daemon/src/agents/pi-extension.ts` reading one fact from the daemon.
  Brian sees: the first reply after he comes back to a conversation arrives
  faster and costs less, and nothing else.

**Cost.** One refresh costs about a cache read of the whole prompt (a 100k
prompt on Opus is cents) and Pi only sends it when it expects to save more.
The event wiring is a day. **Verdict: streaming now (it is the default, no
work); idle through the decision event later**, once the port is in and the
desk can say who is looking.

## 5. Mid-conversation system messages — transcript-aware prompt and tool changes

**What it is.** The session file (not the RPC) records the prompt and tool
loadout as system messages: the first request persists every section and
tool declaration; a later change — a skill loaded, tools activated, a section
an extension edits in `before_agent_start` through `systemPromptOptions` —
persists as a system message that patches `sections` by name and lists
`toolsAdded` / `toolsRemoved`. The provider receives the delta appended to
the conversation, so the cached prefix stays valid; a provider that cannot
represent the transition gets a full checkpoint instead. Extensions are told
to change sections rather than return a whole `systemPrompt`. There is no RPC
command for it: the RPC command set in 1.0 (`src/modes/rpc/rpc-types.ts`) is
the same list Tend speaks today, plus the per-input `disposition`
(`handled` | `queued` | `started`) on `prompt`, `steer` and `follow_up`
responses that 0.99 added.

**What Tend could do, and what it must not.**

- *Mail and steering stay words from a sender.* Tend delivers mail as a
  `prompt` with `streamingBehavior` naming the mode
  (`conversation-host.ts` `deliverMail`), and the transcript presents it
  under Messages with its author. A system message has no author; it is the
  harness talking. Routing mail or a steer through the system prompt would
  hide who said it and break "no hidden words in Brian's messages" from the
  other side: words he never wrote, shown nowhere. **No.**
- *Read the disposition.* `deliverMail` today infers whether a steer landed
  from the queue; 1.0 says it in the response. Decoding `disposition` into
  the `accepted` event lets the host stop guessing. Owner:
  `packages/tend/src/pi-transport.ts`. **Do now** (small, and it de-risks the
  port).
- *Tend's standing facts as a section, not as tool prose.* "You are session X
  in station Y; your reach is …; these are the people here" is harness
  context, exactly what a system section is for, and today it rides inside
  the `tend` tool's description. The materialized extension can own one
  `tend` section through `before_agent_start`, patched on a move, visible in
  the transcript as Tend's own row (§0) and cached as a delta. It keeps the
  ruling intact: guidance lives in the setup's AGENTS.md and injected
  skills; the section states facts Tend owns, never instructions. Owner:
  `apps/daemon/src/agents/pi-extension.ts`. Brian sees: a "reach changed"
  row when a session moves, and no change to his messages. **Later**, with
  §3, because both change what the extension registers.
- *The handoff.* `HANDOFF_FROM_SOURCE` and the carried envelope are Tend's
  words to the target, prepended to a prompt (`packages/tend/src/handoff.ts`).
  They could become a section, but they are a one-time message with a
  sender (Tend, on a limit), and the strategy is user-written. Leave them.

## 6. TUI theme and full-screen by default

**What it is.** `theme` defaults to `system`: Pi asks the terminal for its
foreground, background and 16 ANSI colours and takes each role's hue from
one of them; without an answer it falls back to ANSI indices
(`docs/themes.md`). `tuiMode` defaults to `fullscreen`; `"regular"` or
`--tui-mode regular` keeps scrollback. Theme files take `#rgb`, `oklch()`,
`okhsl()` and an `appearance`. None of it reaches `--mode rpc`.

**What Tend could do.** Tend's conversations never see Pi's TUI. Pi runs in
a Tend terminal only when a person opens one (the Shells station, a zellij
pane). Two checks, no features:

- Does Tend's embedded xterm.js answer the OSC 10 / 11 / 4 colour queries?
  If it does, Pi matches Tend's light and dark tokens by itself; if not, Pi
  falls back to ANSI and still looks right. Unconfirmed either way; a
  five-minute check once the port is installed.
- Fullscreen in a zellij pane that Tend attaches to: scrollback behaves as a
  full-screen program's. A person who wants scrollback sets
  `tuiMode: "regular"` in their own Pi settings. Setup, not Tend.

**Verdict: no Tend work**; one QA note for the install.

## Summary

| Feature | Tend owner | Verdict |
| --- | --- | --- |
| System messages in the session file (defect) | `pi-transport.ts` decode | do now |
| Prompt / steer `disposition` | `pi-transport.ts` decode | do now |
| Cache warming, `streaming` | nothing | on by default, no work |
| Cache warming, `idle` by attention | `pi-extension.ts` ↔ desk fact | later |
| Virtual models: show the dispatched model | `pi-transport.ts` + glance | later; the router is setup |
| Codemode namespace + deferred station actions | `pi-extension.ts` | later, measure the `tend` description first |
| Tend facts as a system section | `pi-extension.ts` | later, with the above |
| Tend as MCP for Pi | AL-05 | there |
| Jev classifiers, image models | none | setup only / no |
| Theme, fullscreen | none | QA note |

## Acceptance

- [ ] The two do-now items land with fixtures from `session-format.md`'s
      example lines and the RPC `disposition` shapes, before the 1.0 port is
      installed.
- [ ] The `tend` tool description's token weight on a Workers session is
      measured and recorded here, and §1/§3 are re-triaged on that number.
- [ ] The unconfirmed items (built-ins under `--mode rpc`, xterm.js colour
      queries) are checked against an installed 1.0 and this ticket says what
      was found.

## Comments

2026-10-01 — Filed from a read of the 1.0 announcement, the changelog
(1.0.0, 0.99.0–0.99.2), `docs/{codemode,virtual-models,mcp,extensions,
settings,session-format,rpc-commands,themes}.md` and `src/core/cache-warmer.ts`,
`src/extensions/tool-search/tool.ts`, `src/modes/rpc/rpc-types.ts` at
`earendil-works/pi@7fbbd5f4`. Nothing was run against a 1.0 child. The
companion page for Brian is `pi-1-0-for-tend.html` in the session scratchpad.
