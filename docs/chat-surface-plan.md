# The chat surface: pi conversations without the terminal

**Status: M0 done (prototype approved-in-progress, committed 2feb257f). This
document is the complete execution plan for making it real.** A fresh session
should be able to build the whole arc from this file plus the tree. The plan
was designed 2026-08-19 (three exploration reports + two design agents +
Brian's rulings); the M0 prototype then proved every risky shape against real
pi the same day.

## 0. Modus operandi (Brian, 2026-08-19)

**Fable implements. Codex `gpt-5.6-sol` at high reasoning reviews. Every
slice, until done.** The loop per slice:

1. Fable implements the slice (read this doc's slice entry + the referenced
   files first).
2. Gates: `bun run check-types` (all three tsconfigs) + `bun test` +
   the slice's own acceptance/exit criterion, all from `tend/`.
2b. **Simplify pass (Brian, 2026-08-19): before every Codex review.** Hunt
   DRY opportunities and split functions doing more than one thing —
   behavior locked, gates re-run after. Each slice's pass reaches ALL the
   arc's previous slices' code, not just the new diff, so duplication that
   only becomes visible when the third copy lands still gets folded.
3. Codex review of the slice's diff:
   ```sh
   git diff <base>..HEAD | codex exec -m gpt-5.6-sol \
     -c model_reasoning_effort=high \
     "Review this diff for Tend (context: tend/docs/chat-surface-plan.md §<slice>).
      Hunt correctness bugs, law violations (verbs, voices, snapshot
      authority, kit pins), and daemon-restart/remote edge cases.
      Findings only, ranked." < /dev/null
   ```
   **Gotchas (cost 2h12m once):** `codex exec` hangs forever reading stdin
   unless input is piped or `< /dev/null` appended; macOS has no `timeout`;
   piping output to `tail` hides everything until exit. Prefer writing the
   diff to a file and passing its path in the prompt.
4. Triage findings per Brian's law: verify each against the code before
   changing anything; fix real defects, answer questions with options for
   Brian only when a finding is a product decision, skip stale ones — and say
   which was which in the commit or a note.
5. Commit the slice (repo style: poetic one-liner, `feat(tend): …`,
   `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`), then next slice.

Genuine product decisions (naming, law changes, visible behavior changes not
covered by a ruling below) go to Brian — never folded in silently.

## 1. Context

Every pi agent session lives in a terminal today: contexts launch
`pi "<prompt>"`, the shim rewrites it to `pi --extension <adapter> "$@"`,
zellij hosts it detached, xterm.js attaches over a native PTY. We are
replacing that with a first-class chat surface that runs `pi --mode rpc`
behind the scenes. Terminals stay for the Shells context and non-agent
programs. Why: expressivity (streaming markdown, tool receipts with diffs,
steer/queue, inline permission prompts — all proven in M0), **Mobile** (chat
is snapshot+RPC-shaped, so it lands at mobile M2 with zero new transport and
softens M3's daemon-hosted-PTY requirement), and the **Drawing Board**
(sketches become conversation content; pi's prompt accepts images).

Strategy (research-settled, do not relitigate): build on `pi --mode rpc`
(documented, stable); shape internal state like pi's experimental
`pi-protocol` — **snapshots are authoritative, progress events are transient
paint**, monotonic revision, status-discriminated transcript items — so the
future `pi-server` is a transport swap. pty+parse rejected; ACP rejected as
lossy. Tend's pi extension (`src/program-adapters/pi-extension.ts`) works
under rpc **unchanged** (verified live).

## 2. Brian's rulings (closed — build to these)

1. **pi version**: upstream `@earendil-works/pi-coding-agent`. The mac runs
   0.84.2 (upgraded 2026-08-19; old scope `@mariozechner` froze at 0.73.1 and
   the installed 0.65.2 lacked `agent_settled`/`get_entries`). dev-brian
   upgrades at M4. The daemon probes at spawn and refuses speakably on a
   too-old pi. No compat layer.
2. **Voices — hand on the frame, print body**: the agent's presence is
   handwritten (`--hand`: status line, settled mark, attribution tick), the
   answer's markdown prints. Thinking = muted mono, collapsed. Tool cards =
   machine receipts. User prints. No third voice. Attribution ticks only on
   **speaker change** (per-turn ticks are noise — M0 feedback).
3. **Supervision — direct daemon child**: pi is a child of the owning daemon
   (remote agents belong to the remote hosting daemon → survive local Tend
   quitting). Daemon restart marks conversations resting; revive re-mints the
   token and resumes the session file whole (proven live in M0). Only an
   in-flight turn is lost. Drain-on-shutdown grace = optional later hardening.
4. **Markdown — vendored minimal renderer** (the M0 one, hardened): streaming
   tolerant, no HTML passthrough, scheme-allowlisted links. No
   streamdown/Shiki in v1.
5. **Composer semantics (Codex CLI parity, verified against openai/codex
   #13595/#13044)**: Enter = steer (lands after the current tool call), Tab
   with a draft while running = queue for when the run is done (`queue`),
   Shift+Enter = newline, Esc = abort while streaming, Tab otherwise = cycle
   thinking level, ⌘/Ctrl+S = draft stash (park/pop/restore-swap/discard;
   per-session persistence in the real build, not one global key).
6. **Feature floor** (all proven in M0 — the real ChatPanel ships them):
   slash palette over `get_commands` (extensions + prompts + `skill:*`),
   `/model` + `/effort` panel-local commands, model dropdown
   (`get_available_models`/`set_model`), effort pill
   (`cycle_thinking_level`), header facts `ctx <k> · <pct>% · $<cost> ·
   cache <pct>%` from `get_session_stats` (cacheHit =
   cacheRead/(input+cacheRead); round percents), tri-state collapsible tool
   cards (reader's toggle beats running/error auto-open), edit cards showing
   `+N −M` collapsed and pi's own `result.details.diff` expanded, inline
   extension-UI dialogs that remain as receipts, queue chips
   ("next tool call ·"/"when done ·").

## 3. What exists (M0, commit 2feb257f)

- `ui/chat-proto.html` + `ui/src/proto/{main.tsx, ChatProto.tsx,
  controller.ts, markdown.tsx, transports.ts, protocol.ts, proto.css}` — the
  approved look and interaction, written to be **promotable**.
- `ui/chat-proto-bridge.ts` — a standalone Bun bridge hosting one
  `pi --mode rpc --session <file>` child over HTTP+NDJSON on :4519. Its
  splitter, reducer shape, settle-reconcile, and control-command refresh are
  the reference implementation for the daemon's ConversationHost.
- Run it: `bun ui/chat-proto-bridge.ts` (env `CHAT_PROTO_CWD`, `CHAT_PROTO_ARGS`
  e.g. `--model-profile sub`, `CHAT_PROTO_PORT`) + `bun run dev` →
  `localhost:5173/chat-proto.html` (`?fixture` = scripted tape, no tokens).
  Note: the `api` model profile needs `PI_FIREWORKS_API_KEY`, absent from
  login shells; `sub` (openai-codex OAuth) works everywhere.
- The Vite `/proto` proxy arm and the bridge's ui/tsconfig.json inclusion.
- The prototype stays alive during the build as the design reference; it is
  deleted in the final cleanup slice only after the real panel supersedes it.

## 4. pi RPC facts the implementation must respect

- **Framing**: strict LF-only JSONL; strip trailing `\r`; Node `readline` is
  non-compliant (splits U+2028/U+2029). Keep the M0 splitter; 1 MiB line
  bound (mirror pi-extension.ts's MAX_STREAM_LINE_BYTES).
- **Pi commands** (all take optional `id` for correlation): `prompt {message,
  images?, streamingBehavior?: "steer"|"followUp"}` (Tend resolves uploaded
  machine-file handles and supplies native image payloads here internally;
  `streamingBehavior` is required when streaming,
  else pi errors — surface pi's refusal speakably), `steer`, `follow_up`,
  `abort`, `get_state`, `get_messages`, `get_entries {since?}` → `{entries,
  leafId}` (durable cursor), `get_tree`, `get_session_stats` (tokens/cost/
  contextUsage), `get_commands`, `set_model {provider, modelId}`,
  `cycle_model`, `get_available_models`, `set_thinking_level {level}`,
  `cycle_thinking_level`, `get_available_thinking_levels`, `compact`,
  `set_session_name`, `bash`, `abort_bash`, `fork`, `switch_session`.
- **Events**: `agent_start`, `agent_end` (may be followed by retries/queued
  continuations), **`agent_settled` = the honest done** (gate spinners and
  reconciles on it, never on agent_end), `turn_start/end`,
  `message_start/update/end` (update = incremental deltas by `contentIndex`:
  text/thinking/toolcall; `message_end.message` authoritative),
  `tool_execution_start/update/end` (**`partialResult` is CUMULATIVE —
  replace, never append**; `end.result.details` carries e.g. the edit tool's
  `{diff, patch, firstChangedLine}`), `queue_update`, `compaction_start/end`,
  `auto_retry_start/end`, `extension_error`, `bash_execution_update`.
- **Extension UI Protocol**: `extension_ui_request` with `method` ∈ dialogs
  (`select`/`confirm`/`input`/`editor` — block until
  `extension_ui_response {id, value|confirmed|cancelled}`) or fire-and-forget
  (`notify`, `setStatus` → feed the card's agent hand-line, `setWidget`,
  `setTitle`, `set_editor_text`). pi owns dialog timeouts (auto-resolves);
  Tend displays deadlines and relays answers, never answers for the user.
- **Sessions**: JSONL **trees** (`id`/`parentId`, 8-hex ids);
  `--session <path>` = open-or-create resume. v1 renders the active path;
  keep parentId in the model (fork/tree UI is v2).
- **Message shapes**: user content = string | (text|image)[] ; assistant
  content blocks = text | thinking | toolCall {id,name,arguments}; toolResult
  {toolCallId, content, isError, details?}; bashExecution; custom (extension-
  authored, `display` flag) — render via a small registry (drawing-board seam).

## 5. Architecture (approved design)

### Daemon — new `src/conversation/`

- **`pi-rpc-client.ts`** — child spawn custody, the LF splitter,
  request/response correlation, event fan-out, version probe (required
  command set present, else speakable refusal). Types the command/event
  unions locally; do NOT import pi's libraries.
- **`conversation-host.ts`** — per-session runtime registry beside the
  terminal registry in `session-host.ts`: spawn/kill/revive by session kind;
  events → `ConversationState` reducer (shaped like the bridge's, plus
  `epoch` = child incarnation); pending-request table; subscribe API for the
  stream route; **coarse-transition-only** writes of the summary through the
  state writer (agent start/settled, request asked/answered, model change,
  exit — never per delta).
- **`conversation-state.ts`** — ConversationState/TranscriptItem/event types
  + summary projection; renderer-shared names go through
  `src/wire-vocabulary.ts` (imports-nothing law).
- **Transcript custody**: pi's session JSONL is the durable record; the
  daemon holds an in-memory snapshot-authoritative projection per running
  child (rebuilt at spawn from `get_entries`, maintained from events,
  re-read whole on every `agent_settled`). NOT persisted in the state
  document. Resting sessions keep a retained last-snapshot for the daemon's
  lifetime; post-restart transcript returns on revive (M5 may add read-only
  JSONL loading).
- Session file: `<stateDirectory>/conversations/<session-id>.jsonl`, recorded
  on the SessionRecord at spawn. Spawn goes through the existing shim
  (`session-host.ts:475` credential sandwich applies unchanged; args
  `["--mode","rpc","--session",<path>]` — the shim carries them through and
  the tools bridge registers under rpc, verified in M0).

### SDK authoring shape (mirrors the Terminal precedent)

```ts
// src/tend/index.ts — generic interface beside Terminal
interface AgentProgram { id: string; command(input: {sessionFile: string}): {executable, args} }
// src/tend/agents.ts — new module like tend/terminals
export const pi = (options?) => AgentProgram
// context file
machine: local({ terminal: zellij(), agent: pi() })   // agent optional
// spawn union — a conversation is still a session; no new spawn verb (§4 law)
sessions.spawn({ displayName, launch: Launch } | { displayName, conversation: { prompt?, cwd?, env?, skills? } })
```

SessionRecord gains `run: {kind:"terminal"} | {kind:"conversation", program,
sessionFile, draft?}` (absent = terminal, restore-compat; absent draft = empty).
Move legality extends
`declaredFacts` with the agent program id. (Amended 2026-09-23 by Brian's
ruling: a conversation moves as it is and keeps its program; the
destination need only share its machine and offer that program by id, and
its declared agent is the default for new conversations alone — see
`agents/providers.md`.) Naming DECIDED (D1 in
`chat-surface-decisions.md`): `conversation` for the kind/spawn key; `agent`
for the adapter.

### Wire

```
GET  /v1/sessions/<id>/conversation/stream      (NDJSON, board-stream skeleton)
  hello{epoch} → snapshot{state} → progress{revision, event}
  Coalescing law: consumer lags → drop progress, mark dirty, re-send one full
  snapshot. (Every snapshot must be WHOLE — a partial snapshot wipes the
  renderer, learned in M0.)

POST /v1/rpc/machines.upload      {machine, name, mimeType, sizeBytes, data} → uploaded file handle
POST /v1/rpc/machines.discard     uploaded file handle
POST /v1/rpc/sessions.prompt      {id, message, attachments?, delivery: "queue"|"steer", recall}
POST /v1/rpc/sessions.draft       {id, draft}  // text-only replacement, 16 KiB UTF-8
POST /v1/rpc/sessions.abort       {id}
POST /v1/rpc/sessions.respond     {id, requestId, response}    // extension-UI answers
POST /v1/rpc/sessions.configure   {id, model?|thinkingLevel?|compact?}
POST /v1/rpc/sessions.transcript  {id, epoch?, sinceRevision?} → {epoch, revision, items}
POST /v1/rpc/sessions.agentInfo   {id} → {commands, models, thinkingLevels, stats}   // reads
```

All chat writes are verbs in `TEND_TOOL_DEFINITIONS`; `machines.upload` and
`machines.discard` are user infrastructure rather than context/agent tools.
InvocationId replay makes mobile retries safe. Conversation scope is user +
owning-context only;
**the agent credential gets none**. Board snapshot gains a cheap `conversation` summary
on WireSession: `{program, status: idle|running|waiting|exited, revision,
epoch, pendingRequests, model?, contextPercent?}` — written on coarse
transitions only; bodies never ride the board snapshot. Durable coordination
messages stay on the existing `sessions.send` / `sessions.messages` transport
and each delivered message appears in the transcript as its own folded row on the agent's side.
Ordinary human chat continues through the conversation composer and
`sessions.prompt`. Pending dialogs: `status:"waiting"` + count on the summary
(cards summon via the existing attention/stamp system); daemon restart drops
pending requests with the child (correct — the asker is gone). Queue removal:
pi RPC has no unqueue command — chips stay display-only until pi grows one
(do not fake it).

New GET route needs its `src-tauri/src/uds.rs` allowlist arm and a live.html
Vite proxy arm.

### Renderer (shell furniture in v1 — no kit-pin changes)

- `Stage.tsx` dispatches on the session's `conversation` fact: chat-capable →
  `ChatPanel` keyed by session id; otherwise xterm unchanged. Floating
  windows stay terminal-only. **No "Screen" toggle** — an rpc child has no
  TTY; the escape hatch is a sibling shell in the same cwd (spawnable today)
  and pi's `bash` command surfaced later.
- Files promoted from `ui/src/proto/`: `ChatPanel.tsx`, `ChatTranscript.tsx`
  (add end-anchored virtualization; tail-follow only while pinned;
  jump-to-latest), `ChatMessage.tsx` (frozen completed entries, memoized;
  only the live tail renders, rAF-coalesced), `ToolCallCard.tsx`,
  `ChatComposer.tsx`, `chat-session.ts` (the controller — optimistic deltas,
  snapshot-reconcile on gap keyed by revision/epoch), `chat-markdown.tsx`.
- Ports: `TendChatPort` on `TendClientPort` (transcript/subscribe/prompt/
  draft/steer/followUp/abort/respond/configure/agentInfo), plus the independent
  `machineFiles.upload(machine, file)` and `machineFiles.discard(file)`
  utilities, implemented in
  tauri-client + live-client, refused politely by the fake
  (`chatUnavailable`, like attachmentUnavailable at client.ts:323). **Mount
  in live.html from day one — that IS the mobile-readiness proof.**
- Esc: panel class joins the Esc exclusions (App.tsx ~l.1726-1750);
  double-Esc guard so one keypress never both aborts and folds.
- Wake-on-send: resting session shows read-only transcript + live composer;
  send button reads "Wake & send" (revive verb + prompt in one gesture —
  lawful: prompt is a verb, unlike mail). The Stage's existing Wake button
  stays.
- Cards: fact-shaped glances only — streaming pulse, `needs-you` stamp,
  `setStatus`-fed agent hand-line. No transcript text on the wire.
- Performance: overview subscribes to ZERO chat streams (glances ride the
  coalesced board snapshot); one live chat subscription at a time (the staged
  session); last-page-first transcript paint. Composer text writes after a
  350ms quiet window, serializes one request at a time, coalesces to the newest
  waiting value, and flushes on navigation; the conversation stream carries
  accepted draft replacements between devices.

### Remote

- Verbs + reads forward through `remote-routing.ts` by session id — new arms,
  nothing new in kind. Hosting daemon spawns pi locally (full credential
  capability, survives local quit).
- **The one gap**: a stream proxy arm on the reading daemon — resolve the
  owning machine from the merged snapshot, open the same route over that
  machine's DaemonChannel (forwarded UDS; ControlMaster multiplexes), pipe
  bytes with backpressure. Pure relay; hello/epoch/revisions are the hosting
  daemon's.

## 6. Slices

Each slice ends: gates green → Codex gpt-5.6-sol high review → findings
triaged → commit. Base every review diff on the previous slice's commit.

- **S1 — vocabulary + record**: `run` discriminator on SessionRecord
  (tombstone-compatible decode: absent = terminal), `conversation` summary
  projection in `state-document.ts`, shared names in `wire-vocabulary.ts`
  (+ BUILD_ID bump). Exit: state-document tests green, restore of an old
  document unchanged.
- **S2 — pi-rpc-client + fake-pi**: promote the bridge's client core into
  `src/conversation/pi-rpc-client.ts` (spawn custody, splitter, correlation,
  probe); write `acceptance/agents/fake-pi.ts` (deterministic events, one
  confirm, a scripted edit with details.diff — mirror the M0 fixture tape).
  Exit: bun test drives one prompt end-to-end against fake-pi AND a smoke
  against real pi.
- **S3 — ConversationHost**: registry beside terminals in `session-host.ts`;
  spawn/kill/revive custody (token re-mint, CAS incarnation, boot
  reconciliation marks conversations resting); reducer + epoch/revision;
  coarse summary writes. Exit: acceptance — spawn fake-pi conversation, kill,
  revive resumes the session file; daemon restart → resting.
- **S4 — verbs + reads**: `sessions.prompt/draft/abort/respond/configure/
  transcript/agentInfo` in `procedures.ts` + TEND_TOOL_DEFINITIONS (compile-
  time pins enforce completeness); credential scoping (user + owning
  context; agent gets none); invocationId replay. Exit: acceptance
  round-trips each verb; agent-token refusal test.
- **S5 — the stream route**: `GET /v1/sessions/<id>/conversation/stream` in
  `daemon-server.ts` on the board-stream skeleton with the coalescing law;
  uds.rs allowlist arm; Vite proxy arm. Exit: walking-skeleton-style test —
  real socket, hello/snapshot/progress, lag → whole snapshot.
- **S6 — SDK + spawn**: `AgentProgram` + `agents.ts pi()`, `agent` in
  `local()`/`ssh()`, spawn union, declaredFacts move legality; migrate ONE
  example context (`examples/contexts/workers`) to `{conversation:{prompt}}`.
  Exit: examples tsconfig green, spawn acceptance for both kinds coexisting.
- **S7 — renderer port + panel**: `TendChatPort` on all four client impls;
  promote the proto components (keep the proto page working until S10);
  Stage mount by `conversation` fact; Esc exclusions; live.html proof. Exit:
  ChatPanel drives a fake-pi conversation in live.html against a real
  daemon; ui tests for the controller (10k-delta churn bound, identity-stable
  completed entries, snapshot-reconcile on induced gap).
- **S8 — fidelity + control**: steer/queue/stash (stash keyed per session),
  agent_settled gating, queue chips, tool cards + diffs + markdown
  (hardened: the M0 regex-recursion and first-line-consumption fixes carry
  over — see §7), slash palette via `sessions.agentInfo`, model dropdown +
  effort pill + Tab, header stats, wake-on-send. Exit: feature-floor
  checklist (§2.6) demonstrated live.
- **S9 — extension-UI relay**: pendingRequests on ConversationState +
  summary `waiting`; `sessions.respond`; inline dialog cards + answered
  receipts; card `needs-you` stamp; `setStatus` → agent hand-line. Exit:
  fake-pi's scripted confirm answered end-to-end; Brian's permission
  extensions verified live under rpc.
- **S10 — remote**: routing arms + the stream proxy; upgrade dev-brian's pi
  to @earendil-works; migrate the real `workers` context on dev-brian as the
  proving context. Exit: a remote conversation streams into the local app;
  local Tend quit leaves it running; revive after hosting-daemon bounce.
- **S11 — migration + polish**: remaining contexts (planner, pr-reviewers,
  pr-babysitters — userland edits on brian-setup; shells unchanged; old
  zellij pi sessions stay valid terminal sessions until killed), attachments
  in the composer (picker/paste/whole-panel drop; images ride pi natively,
  other files are snapshotted onto the owning host before the prompt),
  resting-transcript JSONL read (decide the pi-SessionManager library import
  then), `bash` affordance, mobile-listener check (should be zero new work),
  delete the proto page/bridge or demote to a fixture harness. Exit: all
  five contexts chat-first; full gates; 0.1.x install.

## 7. Gotchas already paid for (do not rediscover)

- A module-global `/g` regex + a recursive parser = infinite loop (recursion
  clobbers `lastIndex`; the outer exec re-matches the same token forever).
  Local regex instance per call. A block parser must consume its first line
  unconditionally or an unclaimed line ("```js extra") stalls the loop.
- Every snapshot must be whole — snapshot-authoritative means a snapshot
  missing a field WIPES that field renderer-side.
- Model-output links: scheme-allowlist hrefs (http(s)/mailto/#/relative);
  `javascript:`/`data:` fall to "#". No HTML passthrough.
- Generic `.x:hover` can out-specific a modifier class and paint a button's
  label invisible — give emphatic buttons their own hover.
- `tool_execution_update.partialResult` replaces; `message_update` deltas
  append. `agent_settled`, not `agent_end`, is done.
- Kit promotion (v2, NOT in these slices): anything exported from `tend/ui`
  must join `CONTEXT_VIEW_MODULES` (two-way pin) and the lucide icon set is
  pinned in THREE places. Shell files import lucide freely.
- Contexts go live via `host.reload`, not daemon bounces; remote contexts
  auto-ship on the sync loop. `bun -e` fetch with `{unix: sockPath}` — curl
  POST is policy-blocked.
- Board stream is NDJSON (not SSE); snapshots ride
  `{type:"snapshot", snapshot:{revision, contexts}}`.

## 8. Open items — all DECIDED (see `chat-surface-decisions.md`)

Brian's standing instruction 2026-08-19: everything is decided; anything
still open gets a good decision, written down. The decisions live in
`tend/docs/chat-surface-decisions.md` (D1–D7 + in-flight rulings), each
revisitable by a one-line ruling:

- Naming: **`conversation`** for kind/spawn key/verbs/route; `chat` = the
  renderer surface only (D1).
- `sessions.configure` = **one verb, exactly one field per call** (D2).
- Card glance stays **facts-only** (D3).
- Drain-on-shutdown grace: **no slice, v2 backlog** (D4).
- Resting-transcript read: **parse the JSONL locally, no pi library** (D5).
- Stash: **per-session key, no migration from the proto key** (D6).
- v2 backlog confirmed as backlog, nothing promoted (D7).

## 9. Verification standard

Per slice: three tsconfigs + full bun suite + the slice exit criterion.
Acceptance tests live in `tend/acceptance/` with scripted credentialed
agents (fake-pi joins mailer.ts). Live proof in `live.html` (browser tab =
the mobile stand-in) before the real app; S10 proves against dev-brian.
Before any install: full gates; the babysitter law — a red test on the
branch is ours regardless of origin.

## Backlog

The v2 items above are tickets under [`backlog/chat-surface/`](../backlog/chat-surface/spec.md) (CH-01…CH-06), opened 2026-09-09.
