# SDK-03 — the agent seam

**The design of record for `backlog/sdk-generality/issues/03-agent-program-transport.md`,
with `backlog/cli-first-citizen/issues/01-first-non-pi-agent.md` (AG-01) as the program
that has to fit through it.**

One generic ndjson child owner in the daemon, one event union on the wire, `pi()` as the
first adapter, Claude Code as the second. The daemon owns the child, the framing, the ids,
the deadlines, the bounds, the state document and revival. The transport owns vocabulary,
and is pure — with one explicit exception, stated below, that is a *fold*, not I/O.

Nothing here is merged by an agent. §9 is the list Brian rules on.

---

## 0. What this design is, and where each part came from

Three designs were written against this ticket and judged. This is the one that ships:

- **Spine and cut-over** from Design 2 — a generic child owner extracted before any
  vocabulary moves, the daemon folding `ConversationEvent` while the wire still ships the
  child's raw frame, and the 1,678-line renderer rewrite standing alone at the end. That
  discipline is the reason it wins: every commit is safe on Brian's daily driver, and the
  one commit whose safety is evidence rather than construction is isolated where it can be
  reviewed as evidence.
- **`decode` as a fold** from Design 1, grafted before commit 1 because it is a signature
  change that cannot be retrofitted after the renderer moves (§1.7, §2.4).
- **Vocabulary** from Design 3 — `ConversationDelta`, `ConversationAnswer`,
  `ProgramDescription`/`ProgramSetting`, `PreparedAttachment`, the typed probe, and
  `transcript { file, select }`.
- **Four corrections** from the t3code worked example: a discriminated `transport` on day
  one, an opaque `resume` cursor, pending asks in durable state rather than in the memo, and
  two settle milestones instead of one.

§8 records what was deliberately refused, with reasons. Refusals are decisions; they belong
in the PR body beside the open questions.

### Verified in this environment

| Claim | How |
| --- | --- |
| `conversation-state.ts:129` is `const isAskerTool = (toolName: string): boolean => /ask/i.test(toolName)`; `:296-326` close a dialog when its asking tool ends | read |
| `conversation-host.ts` reads the wall clock at `:492, :699, :856, :1741` | grep |
| `conversation-host.ts:1479,1495` does `readFile → base64` and composes `ATTACHMENT_MANIFEST_HEADER` | read |
| `packages/protocol/src/wire-vocabulary.ts` already exports `ConversationAsk` (`:317`), `FREEFORM_SENTINEL` (`:361`), `HAND_STATUS_KEY` (`:118`), and `CONVERSATION_STATUSES` still carries `compacting` (`:250`) | read |
| `packages/kit/src/index.ts:21` re-exports `FREEFORM_SENTINEL`, `isFreeformOption`, `AskKind`, `ConversationAsk` | read |
| `packages/protocol/src/test-clock.ts` ships, and its own header forbids timer mocks and patched globals | read |
| `tooling/check-boundaries.ts` exists and runs inside `bun run check-deps` | read, `package.json:30` |
| Sizes: `chat-session.ts` 1,678 · `conversation-host.ts` 2,022 · `conversation-pages.ts` 475 · `conversation-state.ts` 564 · `option-cards.ts` 119 | `wc -l` |
| claude 2.1.273 ships `--input-format stream-json`, `--output-format stream-json`, `--include-partial-messages`, `--permission-prompts host\|none` (default `host`), `--permission-mode acceptEdits\|auto\|bypassPermissions\|manual\|dontAsk\|plan`, `--resume`, `--fork-session`, `--session-id` | `claude --help` |
| Its control protocol carries `control_request`, `control_response`, `control_cancel_request`, and the subtypes `initialize`, `can_use_tool`, `interrupt`, `set_permission_mode`, `set_model`, `hook_callback`, `mcp_message`, `request_user_dialog`; its stream carries `stream_event`, `content_block_start/delta/stop`, `compact_boundary`; `initialize` answers `availableModels` / `availableOutputStyles` / `permissionMode` / `outputStyle`; permission verdicts are `behavior: "allow" \| "deny"` with `updatedInput`; transcript lines chain on `parentUuid` | `grep -a` over the shipped binary |
| It also volunteers `active_goal`, `autocompact_state`, `commands_changed` — frames in no published schema | same |

### Carried from the research record, **not** verified here — confirm before AG-02/AG-03

Codex `app-server` method names and OpenCode's HTTP/ACP surfaces (§7.3, §7.4). Sources are
cited inline. Their mapping tables are written to be falsifiable, not authoritative.

---

## 1. The interface

```ts
// packages/tend/src/index.ts — SDK-03 as it ships.

// ---------------------------------------------------------------------------
// 1.1 The program
// ---------------------------------------------------------------------------

export type AgentLaunchInput = {
  /** A private directory Tend owns for this session's durable state. The
   *  adapter alone decides what lives inside it. Replaces `sessionFile`:
   *  pi passes `--session <stateDir>/session.jsonl`; Claude Code keeps its
   *  home from the captured environment and declares its project directory
   *  as a read root (§9.4). */
  readonly stateDir: string
  /** The private immutable launch files Tend prepared from `files`. */
  readonly files?: Readonly<Record<string, string>>
  /** Whatever this program last emitted as `{kind:"resume"}`, handed back
   *  verbatim. Absent on a first launch. The daemon persists it on the
   *  record, never reads inside it, and bounds its encoded size. This is
   *  what lets a program whose identity is an id it mints — Claude Code's
   *  session uuid, Codex's thread id — be revived at all. */
  readonly resume?: unknown
  /** The inherited-plus-authored environment captured once, before this
   *  command is called and before asynchronous launch preparation: the base
   *  a program reads to derive caller-specific configuration, and the base
   *  its own returned `env` is merged against. Optional so a direct
   *  `command` caller stays compatible; the daemon always supplies it. */
  readonly environment?: Readonly<Record<string, string>>
}

export interface AgentProgram {
  readonly id: string
  /** Source data copied to private immutable files for this session's launch. */
  readonly files?: Readonly<Record<string, string>>
  command(input: AgentLaunchInput): {
    executable: string
    args: string[]
    env?: Record<string, string>
  }
  readonly transport: ConversationTransport
}

// ---------------------------------------------------------------------------
// 1.2 What Tend asks a conversation to do. Mirrors the verbs one to one.
// ---------------------------------------------------------------------------

export type ConversationRequest =
  | { kind: "prompt"; message: string; attachments?: readonly PreparedAttachment[]; mode?: string }
  | { kind: "abort" }
  | {
      kind: "respond"
      /** The PROGRAM's id for the question, relayed back untouched. */
      requestId: string
      answer: ConversationAnswer
      /** The opaque `detail` the adapter attached to its `request` event,
       *  handed back from the daemon's durable pending-ask ledger. This is
       *  what makes answering memory-free: an ask answered after a daemon
       *  restart, or from a phone, encodes exactly as one answered live. */
      detail?: unknown
    }
  | { kind: "configure"; setting: string; value: unknown }
  | { kind: "describe" }                    // answers the transcript's `program` slot
  | { kind: "history"; cursor?: string }    // a STANDING child pages its own transcript
  | { kind: "probe"; probe: ProbeRequest }  // one declared probe, riding the same encode path

/** Only the two read verbs may be probed, so the ticket's "each must be
 *  read-only" is a type rather than an adapter's promise. */
export type ProbeRequest =
  | { kind: "describe" }
  | { kind: "history"; cursor?: string }

/** An attachment the daemon has already claimed to a path the child can read.
 *  `base64` is filled by the daemon, inside its own bound, so `encode` can
 *  inline an image without doing I/O: pi takes `images:[{type,data,mimeType}]`,
 *  Claude takes an `{type:"image",source:{type:"base64",media_type,data}}`
 *  block, and a program with neither writes `path` into its prompt text.
 *  Closes a verified gap — `conversation-host.ts:1479,1495` does the readFile,
 *  the base64 and pi's ATTACHMENT_MANIFEST_HEADER phrasing today, on the
 *  prompt path, which a pure `encode` cannot do. */
export type PreparedAttachment = {
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly path: string
  readonly base64?: string
}

/** What a desk sends back for an ask. Closed, because the renderer builds it
 *  and must not know any program's answer shape. A permission verdict is a
 *  `choice` drawn from the ask's own options, so allow / deny / allow-and-
 *  don't-ask-again / allow-with-edited-input all fit without Tend owning a
 *  permission vocabulary. This is what deletes FREEFORM_SENTINEL from
 *  `SessionSurface.tsx:535`: the desk says "the user typed their own", and
 *  pi's adapter — not the renderer — knows pi spells that
 *  "✏️ Type custom response...". */
export type ConversationAnswer =
  | { kind: "choice"; value: string }
  | { kind: "text"; text: string }
  | { kind: "cancelled" }

// ---------------------------------------------------------------------------
// 1.3 The two shapes a person reads
// ---------------------------------------------------------------------------
//
// The ticket writes `item: unknown` and `request: unknown`. All three designs
// independently concluded that cannot satisfy the ticket's own acceptance
// criterion 2 — a second adapter must PAINT, or `fakeAgent()`'s transcript is
// blank and the pi-shaped reduction stays in `chat-session.ts`. That
// convergence is evidence, so this is a recommendation with reasoning (§9.1),
// not an open question.
//
// The fix is not a program vocabulary. It is a READING vocabulary: four roles
// and a handful of part kinds, which are facts about a person looking at a
// conversation, not about any agent. The program's own object rides opaque in
// `detail`, the same deal `DefaultCardDraw` gets in §9 of the rebuild plan.

export type ConversationPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "thinking"; readonly text: string }
  | {
      readonly kind: "tool"
      readonly callId: string
      readonly name: string
      readonly input?: unknown
      readonly state: "running" | "done" | "failed"
      readonly output?: string
      readonly detail?: unknown
    }
  | { readonly kind: "note"; readonly text: string; readonly note?: "compaction" | "system" }
  /** An image the person attached, one part per image, no bytes: the
   *  renderer's "n images attached" is a count of these and the data stays
   *  in `detail`. (Amended 2026-09-16, review of commit 4: the first adapter
   *  found the reading vocabulary had no word for what `imageCount` and the
   *  pager's deferred image blocks carry today.) */
  | { readonly kind: "image"; readonly mimeType?: string }

export type ConversationItem = {
  readonly role: "user" | "agent" | "tool" | "note"
  readonly parts: readonly ConversationPart[]
  readonly at?: string
  /** The program's own object. Tend stores and ships it and reads nothing in
   *  it; a program-supplied view (CFG-01) paints from it. */
  readonly detail?: unknown
}

/** Streaming paint of the open item. pi keys its sub-types on `contentIndex`
 *  (`chat-session.ts:918-955`); Claude keys `content_block_start/_delta/_stop`
 *  on `index`. Same machine, two spellings — this is the spelling Tend paints,
 *  and it maps 1:1 onto both. The existing paint budgets
 *  (CONVERSATION_PAINT_BYTES / MAX_PART_INDEX / MAX_TOOLS) keep working
 *  unchanged, because they bound parts and bytes and those are now Tend's own
 *  units. A whole-item `delta` would re-send a growing item per token. */
export type ConversationDelta =
  | { readonly part: number; readonly op: "open"; readonly body: ConversationPart }
  | { readonly part: number; readonly op: "append"; readonly text: string }
  | { readonly part: number; readonly op: "close"; readonly body?: ConversationPart }

/** One ask, whole — the dialog card's source and the glance's. This EXTENDS
 *  `packages/protocol/src/wire-vocabulary.ts:317`'s existing `ConversationAsk`
 *  (re-exported from `packages/kit/src/index.ts:21`, used by
 *  `examples/contexts/brian/lib/ask-answer.tsx`) rather than colliding with a
 *  second type of the same name on a published surface. `ASK_KINDS` keeps its
 *  four words and stops being "folded from pi's dialog methods" — the fold
 *  moves into pi's adapter. */
export type ConversationAsk = {
  readonly requestId: string
  readonly kind: "select" | "permission" | "text" | "secret"
  readonly title?: string
  readonly message?: string
  readonly options?: readonly { value: string; label: string; description?: string }[]
  /** The option the program leans toward (pi's `default`/`recommended`). */
  readonly lean?: string
  readonly placeholder?: string
  /** A select that also takes the user's own words. Retires FREEFORM_SENTINEL:
   *  pi's ask-user carries a literal sentinel option, and Claude's
   *  AskUserQuestion schema says "There should be no 'Other' option, that will
   *  be provided automatically". Both are the same fact, and it is a boolean. */
  readonly allowFreeform?: boolean
  /** A secret's sign-in address, opened by the device answering. */
  readonly open?: string
  /** The PROGRAM's own deadline, if it has one. Tend prints it and acts on
   *  nothing (§4.4). */
  readonly expiresAt?: string
  /** The program's own request object — a diff, a command line, a tool's
   *  arguments — for the detail pane, and handed back verbatim on `respond`. */
  readonly detail?: unknown
}

// ---------------------------------------------------------------------------
// 1.4 What Tend learns from a conversation
// ---------------------------------------------------------------------------

export type ConversationEvent =
  /** The run pill. `waiting` is DERIVED by the daemon from the pending asks
   *  and is never sent by a transport, so it cannot drift. `busy` is the
   *  program's own word for an operation that refuses new words
   *  ("compacting", "reindexing"): Tend prints it, blocks the composer while
   *  it stands, and never matches on it. */
  | { kind: "status"; status: "idle" | "running" | "exited"; busy?: string }
  /** The durable record is complete past `cursor` and a re-read is
   *  worthwhile. Deliberately SEPARATE from `status`: a late transcript read
   *  or a reconcile must not retroactively extend how long the card shows the
   *  agent working. Today's host reconciles on `agent_settled || compaction_end`
   *  — two pi names, one trigger; this is one Tend name and the right trigger. */
  | { kind: "settled"; cursor?: string }
  | { kind: "item"; item: ConversationItem; cursor?: string }
  | { kind: "delta"; delta: ConversationDelta }
  | { kind: "request"; ask: ConversationAsk }
  /** That ask is no longer pending — answered, withdrawn, timed out by the
   *  program, or its asking tool ended. NEVER "the program replied". */
  | { kind: "answered"; requestId: string }
  /** The agent's hand line. Replaces the HAND_STATUS_KEY convention. */
  | { kind: "statusLine"; text: string | null }
  /** The whole current chip set, replace-whole. */
  | { kind: "chips"; chips: readonly { label: string; value: string }[] }
  | { kind: "widget"; key: string; placement: "aboveEditor" | "belowEditor"; lines: readonly string[] | null }
  | { kind: "draft"; text: string }
  | { kind: "queue"; queued: readonly { mode?: string; message: string }[] }
  /** `commandId` present = the answer to a `describe`; absent = the program
   *  volunteering that its facts moved. Merged by top-level key, last writer
   *  wins, so a program that needs five reads to describe itself is as
   *  legible as one that answers in a single frame. */
  | { kind: "described"; program: Partial<ProgramDescription>; commandId?: string }
  | {
      kind: "history"
      items: readonly { item: ConversationItem; cursor: string }[]
      next?: string
      commandId?: string
    }
  /** Persist this opaque value on the record and hand it back at the next
   *  `command()`. Bounded, never read. */
  | { kind: "resume"; resume: unknown }
  /** The outcome of one request Tend sent, named by `context.commandId`. A
   *  refusal is the program's own sentence and is spoken to the user
   *  verbatim — today's `assertPiSuccess`, with no pi in it. */
  | { kind: "accepted"; commandId: string }
  | { kind: "refused"; commandId: string; message: string }
  /** Minted by the daemon from the observed exit; an adapter may also decode
   *  one to supply `reason` before the pipe closes. */
  | { kind: "exited"; code: number | null; reason?: string }

/** Two id spaces meet in this interface and they are named apart on purpose.
 *  `commandId` is TEND's id for a request Tend sent (handed to `encode`,
 *  correlating `accepted`/`refused`/`described`/`history`). `requestId` is the
 *  PROGRAM's id for a question the program asked (correlating
 *  `request`/`answered`/`respond`). Claude's control protocol mints
 *  `request_id`s in BOTH directions; giving both spaces one name guarantees an
 *  adapter author crosses them. */

// ---------------------------------------------------------------------------
// 1.5 What `describe` answers
// ---------------------------------------------------------------------------
//
// The single highest-leverage shape for "a second adapter written from the
// interface alone": without it, `fakeAgent()` paints a transcript but has no
// working controls, and Claude Code's model, effort, permission mode and
// output style each need renderer code. With it, the composer's pickers and
// the slash-command palette are built from data — five reads for pi, one
// `initialize` control_request for Claude, with no model call either way.

export type ProgramDescription = {
  readonly label?: string
  readonly settings: readonly ProgramSetting[]
  readonly commands: readonly { id: string; label: string; description?: string }[]
  readonly chips: readonly { label: string; value: string }[]
}

export type ProgramSetting =
  | {
      /** Free-form, EXCEPT three reserved ids every program that has the
       *  concept should use, so the board can keep sorting and the picker can
       *  keep its place: `model`, `effort`, `permissionMode`. A program
       *  without the concept simply declares no such setting; Tend never mints
       *  permission vocabulary of its own, and the documented fallback for an
       *  agent whose modes Tend does not recognise is always-ask. */
      id: string
      label: string
      kind: "choice"
      value?: string
      /** Recorded on the lane and re-applied at every revive (§5, "what a lane
       *  wears"). This is where SDK-02's per-revive settings replay lands. */
      worn?: boolean
      options: readonly { value: string; label: string; description?: string }[]
    }
  | { id: string; label: string; kind: "text"; value?: string; worn?: boolean }
  /** A setting with no value — compaction, a slash command. `configure` sends
   *  it with `value: null`. */
  | { id: string; label: string; kind: "action" }

// ---------------------------------------------------------------------------
// 1.6 The transport — a discriminated union on day one
// ---------------------------------------------------------------------------
//
// A union of one arm today. The discriminant exists from the first commit so
// that the second arm (§7.4) is ADDITIVE rather than a custody rewrite. The
// verified reason: there is no shared wire across providers. Claude goes
// through stream-json over stdio, Codex through app-server JSON-RPC over
// stdio, OpenCode through HTTP + one global SSE stream against a long-lived
// shared `opencode serve`. The first two are children. The third is not, and
// pretending `framing` alone separates them is what forces a rewrite later.

export type ConversationTransport = ChildTransport
// ...and, when SDK-0x adds it: `| ServiceTransport` (§7.4). Reserved, not shipped.

export interface ChildTransport {
  readonly kind: "child"
  /** Stdin/stdout framing Tend applies. Only ndjson at first. */
  readonly framing: "ndjson"
  /** Delivery modes `prompt.mode` may name, in the program's own words. pi
   *  ships `[{id:"steer"},{id:"followUp"}]`; Claude ships none, and the daemon
   *  refuses a mode no program declared. */
  readonly modes?: readonly { id: string; label: string }[]
  /** Sent once at spawn to prove the child speaks this transport. A failed or
   *  unanswered probe is a speakable refusal carrying the program's own
   *  `refused` sentence. Each entry rides `{kind:"probe"}` through `encode`,
   *  so it gets a command id and the same correlation as any other request. */
  readonly probe: readonly ProbeRequest[]
  /** The memo a fresh child's first `decode` is given. Default `undefined`. */
  readonly memo0?: unknown
  /** Where this program keeps the transcript a RESTING session is read from,
   *  and how to shape it (§3). The daemon does every byte of I/O — stat,
   *  streaming line reader, the 64 MiB budget, symlink refusal,
   *  `ConversationReadFailure("resource-limit")` — and hands parsed lines in
   *  file order. `select` is a pure synchronous fold, so "adapters are pure"
   *  stays literally true. A program with no local transcript omits this and
   *  its resting sessions read empty until a revive. */
  readonly transcript?: {
    file(stateDir: string): string
    select(
      lines: readonly unknown[],
      page: { cursor?: string; limit: number },
    ): { items: readonly { item: ConversationItem; cursor: string }[]; next?: string }
  }
  /** Turn a request into zero or more frames to write. Pure. */
  encode(request: ConversationRequest, context: { commandId: string }): readonly unknown[]
  /** Turn one frame into zero or more events, carrying the fold forward.
   *  Unknown frames yield `{events: [], memo}` — and they WILL: claude 2.1.273
   *  volunteers `active_goal` and `autocompact_state`, in no published schema.
   *  Pure. */
  decode(
    frame: unknown,
    memo: unknown,
  ): { readonly events: readonly ConversationEvent[]; readonly memo: unknown }
}
```

### 1.7 Why `decode` is a fold, and what the memo may not be

`decode(frame, memo) -> {events, memo}` is the one departure from the ticket's signature
that cannot be added later, because every consumer downstream of it is rewritten in this
branch.

The premise is verified in the tree. `conversation-state.ts:129` is
`const isAskerTool = (toolName: string): boolean => /ask/i.test(toolName)`, and lines
296-326 close a dialog when its *asking tool* ends — because **pi never announces that a
dialog is gone**. A daemon-side `answered` that arrives only when the program says so is
false for program one. That inference has to live somewhere; the ticket demands it leave the
daemon; the only pure place it can go is an explicit memo the adapter threads itself. pi's
memo carries the running tools, the dialog-to-tool tie, the status-key map and the chip set
— exactly what `runningTools`, `dialogTools` and `statusLines` hold today.

Hard limits, so the memo cannot become a second state document:

- The daemon **bounds its encoded size** per incarnation and refuses the program speakably
  when it is exceeded. Starting bound: 256 KiB, revisited once a real adapter exists.
- It is **reset at every spawn and revive**. It is a decode aid, not a ledger.
- The daemon **never reads inside it**, and it never crosses the wire.
- **Pending asks do not live here.** They live in durable state, and `respond` carries the
  ask's stored `detail` back into `encode` (§1.2). That is the hard limit on this graft:
  because the memo dies at every restart, an ask ledger inside it would lose every
  outstanding permission prompt on a daemon restart — and under Brian's decision that every
  agent approval is a Tend `request`, that is the failure that matters most.

---

## 2. What crosses the stream

The conversation stream keeps its three line types and only the payloads change.

### 2.1 The wire

`hello{epoch}` is unchanged.

`progress{revision, event}` stops being `{revision, event: <raw pi frame>}` with `event`
typed `unknown` (`packages/protocol/src/client.ts`,
`packages/renderer/src/chat/chat-stream.ts:32,164-172`) and becomes an exact-decoded
`ConversationEvent`, checked by a hostile decoder beside the rest of the wire vocabulary the
way every other line is checked. The tolerance existed only because the payload was somebody
else's protocol; that exemption ends.

`snapshot{state}` carries a `ConversationState` with no pi in it:

```
{ epoch, revision, status, busy?, items: {item, cursor?}[], pendingRequests: ConversationAsk[],
  statusLine, chips, widgets, queue, draft, description, exit }
```

Gone: `messages`, `messageEntryIds`, `forkMessages`, `statusLines` (the map), `model`,
`thinkingLevel`, `stats`, `runningTools`, `dialogTools`, `queue.steering`/`queue.followUp`.

### 2.2 The renderer, by event kind

| Event | What the renderer does | What it stops doing |
| --- | --- | --- |
| `status` | run pill; `busy` prints the program's word and blocks the composer | `chat-session.ts:875,1059-1065` matching `compacting`; `packages/protocol/src/compaction-status.ts` is **deleted** |
| `settled` | triggers the authoritative re-read; does **not** touch the run pill | `conversation-host.ts:864`'s two-name `agent_settled \|\| compaction_end` check |
| `item` | appends a row chosen by `item.role` + `part.kind` | `entryFromMessage`/`reduceMessages` (`chat-session.ts:272-395`) switching on `user`/`assistant`/`toolResult`/`bashExecution`/`compactionSummary`/`customType`. `PiMessage` (`chat-protocol.ts:1-56`) is deleted; its per-field knowledge moves into `pi().transport.decode` |
| `delta` | one three-case switch on `op` over a parts array indexed by `part` | `applyDelta`'s six pi sub-types (`chat-session.ts:910-957`). ~370 lines of `applyEvent`/`applyDelta` collapse to roughly a third |
| `request` | `option-cards.ts` builds the card from `ask.kind`/`options`/`lean`/`placeholder`/`allowFreeform`/`open` | `option-cards.ts:60-102` switching on `select`/`confirm`/`input`/`editor` and reading pi's `default`/`recommended` |
| `answered` | closes the card, whoever answered — desktop, phone, or the program withdrawing it | the whole tool-liveness inference: `/ask/i`, `dialogTools`, the tool_execution_end heuristic |
| `statusLine` | the one sanctioned sentence on the card and the row | `HAND_STATUS_KEY` as a convention shared between daemon and protocol |
| `chips` | the composer foot and the glance's quiet facts | `TendBoardConversation.model`/`thinkingLevel`/`contextPercent` as named fields |
| `widget` / `draft` / `queue` | unchanged; already generically typed renderer-side | their daemon-side producers being `setWidget`/`set_editor_text`/`queue_update` by name |
| `described` | model, effort, permission-mode pickers and the slash-command palette built from `settings` and `commands` | per-program renderer code — Claude Code's four controls need none |
| `history` | the pager's existing index, unchanged | — |
| `exited` | the resting frame | — |

`SessionSurface.tsx:535` sends `{kind:"text", text}` instead of `{value: FREEFORM_SENTINEL}`.
`FREEFORM_SENTINEL` and `isFreeformOption` leave `wire-vocabulary.ts:290-296,361-364`,
`packages/kit/src/icons.tsx:116` and `index.ts:21`, and
`packages/protocol/src/context-view-surface.ts:294-295` — so the design-system package stops
having a pi-shaped public API. `examples/contexts/brian/lib/ask-answer.tsx` moves in the
same commit; `check-types:examples` is the gate that proves it.

### 2.3 What does not move

`board-stream.ts:118-134`'s opaque `program: string` and closed status/ask lists,
`ConversationWidgets.tsx`, `ConversationDetail.tsx`, and the pager's byte-range content
viewers already pass this test.

### 2.4 The evidence, not the argument

`chat-session.ts` is 1,678 lines built end to end on pi's vocabulary arriving live: paint
interruption, tool liveness, message folding, the confirmed-ahead outgoing-message
reconciliation and the after-compaction drain all branch on exact pi event names. Commit 10
is a rewrite, not a translation shim, and a subtle regression shows up as a transcript that
paints wrong under load rather than as a failing assertion.

**Merge condition, enforceable at review: `chat-session.ts` shares a PR with nothing else,
and the visual harness against a live pi conversation is the gate rather than a nicety.**

---

## 3. The history choice

**Decided: the adapter's own transcript, read by the daemon and shaped by the transport.
Not a read-only child mode.**

`ChildTransport.transcript = { file(stateDir), select(lines, page) }`. The daemon does the
stat, the streaming line reader, the 64 MiB budget, the symlink refusal, the tolerant
per-line parse and the paging it already does in `readRestingTranscript`
(`conversation-host.ts:290-340`), and hands the parsed lines in file order. The transport
shapes them. `select` takes the whole parsed page rather than one line at a time because
pi's file is an id/parentId tree that must be walked to the active leaf, which no per-line
decoder can do — and it stays a pure synchronous fold, so the purity law survives intact.

The live `{kind:"history", cursor}` verb **stays** and is not redundant. The split is: a
standing child pages over its open stream (pi's `get_entries since:`); a resting session
reads its file. One `history` event kind, two sources; the adapter writes the shaping once.

Four reasons:

1. **Spawning to read is a daily-driver regression measured in minutes.**
   `pi-rpc-client.ts:37-40` sets the probe bound at 120 seconds with the comment "an agent
   program may stand slowly for honest reasons — a devbox agent evaluates a Nix dev shell
   before pi even boots". Under child mode, opening a resting transcript would boot an
   agent, evaluate a dev shell and check credentials before the first line paints. Brian's
   board is mostly resting conversations.
2. **A transcript must outlive the ability to run the agent.** A read that needs a working
   binary, a valid login and a network is not read-only in any sense a person cares about.
   Archived conversations must still open after an auth expiry, an uninstall, or a flag
   change.
3. **A probe must not change anything, and a spawn always does.**
   `pi --mode rpc --session <file>` appends to the file it opens. Claude Code has no
   read-only child mode at all: `--resume` starts a session and `-p` runs a turn — both cost
   money and mutate state. What the Agent SDK itself does is read the session JSONL.
4. **It deletes pi's parser rather than re-homing a duplicate of it.** `PiSessionEntry`,
   `entryPathTo`, `transcriptRowsOf`, `forkMessagesOf` and `readRestingTranscript` (~210
   lines of pi's entry-tree walk in the daemon) leave `apps/daemon` entirely.

**What makes `stateDir` load-bearing rather than cosmetic.** The adapter must arrange for
its durable transcript to live under the directory Tend owns — a directory **private to the
conversation**, as the ticket says, or `file(stateDir)` cannot name one conversation's file
(§4.1). pi passes `--session <stateDir>/session.jsonl`: the same argv shape as today, at a
path one directory deeper for conversations spawned after commit 5. Claude Code can be handed
`CLAUDE_CONFIG_DIR=<stateDir>/claude`, and its transcript resolves at
`<that>/projects/<cwd-slug>/<session-id>.jsonl` with lines chained on `parentUuid` —
verified as a string in the shipped binary. Claude Code cannot be told where to put *one
file*; it can be told where to put its whole home. That is the strongest single argument for
the rename, and it carried a credential-isolation cost later settled in favour of the
environment's home plus one declared read root (§9.4, §9.42).

**The honest cost, named.** A program whose transcript is not a local file cannot serve a
resting read. That is OpenCode's HTTP history — already outside `kind: "child"`, so this
ticket does not pretend to cover it. `transcript` is optional and a program that omits it
reads empty until revived. Better a gap visible in the type than hidden behind a child spawn
that OpenCode also cannot do.

---

## 4. Decisions this ticket makes that the ticket did not ask for

### 4.1 `stateDir` is a private directory per conversation; old records are dual-read

**Revised 2026-09-16 (review of commit 4).** The first draft said `stateDir =
dirname(sessionFile)`, "no bytes move". That derivation is wrong against the tree:
`conversation-host.ts:994` is `join(conversationsDirectory, `${id}.jsonl`)` — one SHARED
directory, files keyed by id — so `dirname` names the same directory for every conversation
and `transcript.file(stateDir)` the same nonexistent `<conversations>/session.jsonl` for all
of them. A transport's `file(stateDir)` takes a directory and no id; the only derivation that
lets it name one conversation's file is a directory per conversation. So:

- `stateDir = <conversationsDirectory>/<id>/`, created by the daemon at spawn (mode 0o700).
  pi is passed `<stateDir>/session.jsonl`; the fake agent writes `<stateDir>/fake-agent.jsonl`.
  Launch files and the process-group ledger stay where they are, keyed by id beside the
  directories.
- An old record carries `run.sessionFile = <conversationsDirectory>/<id>.jsonl`. It is
  **dual-read for one release**: a resting read hands the recorded file's lines to
  `transcript.select` — the transport shapes lines, not paths, so it cannot tell the
  difference. `state-document.ts` and `remote-state-migration.ts` (which reads
  `session.run.sessionFile` at `:82,:112,:446` and slices the conversations-directory prefix
  off it) accept both shapes.
- At the first **revive** after the upgrade the daemon makes the directory and moves
  `<id>.jsonl` into it as `session.jsonl` with one same-filesystem `rename`, then rewrites the
  record with `stateDir`. No bytes are copied, but the path changes: a conversation revived
  under the new daemon is not found by a downgraded 0.1.8. A conversation never revived keeps
  its old path and downgrades cleanly. This is the cost the first draft claimed not to have,
  named for Brian (§9.12).
- `deleteArchived`'s guard (`conversation-host.ts:1291-1299`) becomes "the record's
  `stateDir` is directly under `conversationsDirectory`" and removes that directory; an old
  record removes its file as today. The transcript is still never destroyed outside Tend's
  store.

Until commit 5, `fakeAgent()` derives its state directory from the `sessionFile` it is
handed with `dirname` — the old derivation, kept only because every test gives each fake
conversation its own temporary directory. Commit 5 deletes that shim with the rest.

### 4.2 `compacting` leaves the status list

`CONVERSATION_STATUSES` still carries `compacting` at `wire-vocabulary.ts:250` while SDK-01
already states the list as four. `status{status, busy?}` replaces it with no loss of
behaviour and the program supplies the word. Whether the migration lands here or in SDK-01
is §9.5.

### 4.3 Time is injected in the same commit as the state fold

The four verified wall-clock reads (`conversation-host.ts:492,699,856,1741`) become an
injected `now`, fast-forwarded by `packages/protocol/src/test-clock.ts` — which already
ships and whose own header forbids timer mocks and patched globals. This lands with commit 6
or the tests written there will reach for the forbidden tool.

### 4.4 The unanswered-ask policy: never expire, always visible

pi times its own dialogs out. Claude's `can_use_tool` blocks the tool with **no timeout of
its own** (`timeout_ms` appears on `request_user_dialog`, not on the `can_use_tool` path).
Under Brian's decision that every agent approval becomes a Tend `request`, a missing policy
means one permission prompt parks a lane forever.

Decided: **Tend never expires an ask.** Silently timing a permission prompt into a denial is
a workflow decision and Tend does not mint those. Instead:

- The lane stands `waiting` — derived, as always, from `pendingRequests.length > 0`.
- `ConversationAsk.expiresAt` carries the *program's* deadline when it has one; Tend prints
  it and acts on nothing.
- The daemon records `waitingSince` and the glance says how long, so the conversation card
  shows a lane that has been waiting a long time. A waiting ask that ages is visible; one
  that silently resolves itself is a lie.
- If the child exits with asks pending, they close as `cancelled` and the card says so.

### 4.5 Claude Code's approval channel

`--permission-prompts host` (verified on the installed binary, and its default) over the same
stream-json stdio, so a tool approval becomes a Tend `request` **inside the transport** and
never leaves it. The alternative — `--permission-prompt-tool` pointed at an MCP server —
needs a second process and a second trust path. Recommended as decided (§9.6).

**Permission policy is the provider's; Tend transports it.** Amended 2026-09-20 from Brian's
ruling that provider/harness permissions belong to the provider, not to Tend, and that Tend's
own boundary is the authenticated session calling Tend actions (PR #239). The earlier rule — a
mode that turns approvals off is never offered and never sent — is superseded: Tend does not
decide which provider permission policies are allowed, and does not silently replace one.

- The adapter offers the modes the program documents (`bypassPermissions`, `dontAsk`, `auto`
  included), and `encode` relays the exact `configure{setting:"permissionMode"}` value to
  `set_permission_mode` without filtering it — the program answers for what it supports.
- A current mode the documented list does not carry (one a settings file put the program on)
  leads the menu under its own name; the provider's reported mode is never hidden.
- Launch `args` pass through byte-for-byte, provider-owned permission and sandbox flags
  included. `permissionMode` is checked for shape only (a non-empty string); nothing supplies
  a mode implicitly, and the approval-channel flags Tend needs for JSONL routing
  (`--permission-prompts host`, `--permission-prompt-tool stdio`) remain.
- Routing a provider's prompt through Tend (`can_use_tool` → a Tend `request`) is
  presentation transport, not policy ownership. Tend's credentials still scope and stamp every
  Tend action.

---

## 5. The cut-over

Fifteen commits. Every one lands green on Brian's daily driver. The rule that shapes the
order: **the daemon folds `ConversationEvent` while the wire still ships the child's raw
frame**, so pi renders unchanged by construction and the renderer moves alone, at the end,
with the visual harness as its gate.

Gates on every commit: `bun run check-deps`; `bun run check-types` (core, ui, examples as
touched); `bun test` on every suite touched. No test skipped, disabled or weakened; a test
that moves, moves with its assertions.

| # | Commit | What lands | Why it is safe | Suites |
| --- | --- | --- | --- | --- |
| 1 | `feat(tend): the conversation transport vocabulary, unused` | Everything in §1. `transport` **optional** on `AgentProgram`. `ConversationAsk` extends the protocol's existing type, it does not collide with it. | Additive types; nothing consumes them | `packages/tend` (`index.test.ts`, `transcript-contract.test.ts` pinning the unions) |
| 2 | `refactor(daemon): a generic ndjson child owner` | The custody half of `pi-rpc-client.ts` moves to `conversations/child.ts` — spawn, detached process group, the LF-only 32 MiB splitter, stderr tail, kill escalation, group retirement, drain — with a frame-level API (`write(frame)`, `frames(listener)`, `exited`, `closed`, `kill`, `close`). `pi-rpc-client.ts` becomes a thin shim exporting today's `PiRpcClient` over it. | `conversation-host.ts` is byte-identical; pure extraction | `pi-rpc-client.test.ts` **unchanged**; new `child.test.ts` covers framing and custody directly (cases lifted, not deleted); `process-groups` |
| 3 | `feat(daemon): the transport driver` | `conversations/transport-client.ts` over `child.ts`: mints command ids, calls `encode`, runs every inbound frame through `decode(frame, memo)` holding the memo per incarnation (byte-bounded, reset at spawn/revive), correlates `accepted`/`refused` under the daemon's deadline, runs the probe loop. `PiRpcRefusal` → `ProgramRefusal`. Time injected. | Not wired to any conversation yet | `transport-client.test.ts` against a hand-written fake transport |
| 4 | `feat(tend): pi() speaks the transport` | `packages/tend/src/agents/pi-transport.ts`. Every pi name the daemon holds is written down here once: `prompt`/`steer`/`follow_up`/`abort`; `extension_ui_request`/`extension_ui_response`; `agent_start`/`agent_settled`/`message_*`/`tool_execution_*`/`queue_update`/`compaction_*`; `setStatus`/`setWidget`/`set_editor_text`; the six read commands; the `/ask/i` asker heuristic; the `hand` status key; the freeform sentinel; the id/parentId walk. `REQUIRED_PI_COMMANDS` becomes `probe`. `modes` becomes `[{steer},{followUp}]`. | Additive; the daemon still ignores it | `pi-transport.test.ts` replays the exact tape `fake-pi.ts` and `pi-rpc-client.test.ts` already assert on, so the decoder is pinned to recorded reality **before** anything moves |
| 5 | `feat(daemon): a conversation owns a directory, not a file` | `command({stateDir, files, resume})`; `run.sessionFile` → `run.stateDir` per §4.1 (a directory per conversation, made at spawn; an old record renamed into place at its first revive), dual-read for one release; `resume` persisted on the record and handed back at launch; `launch-files.ts` and `deleteArchived` learn the directory. | Old records are read from their recorded file until revived; a rename is not a copy | `state-document`, `remote-state-migration`, `launch-files`, `conversation-host`, acceptance |
| 6 | `refactor(daemon): the host folds ConversationEvent` | `conversation-state.ts` folds the union: `items {item, cursor}` replace `messages`/`messageEntryIds`/`forkMessages`; `pendingRequests` from `request`/`answered`, **durable, each carrying its opaque `detail`**; `statusLine`/`chips`/`widget`/`draft`/`queue` from their events. `runningTools`/`dialogTools` and `/ask/i` die here. Reconcile fires on `settled`. **`progress` still ships the child's raw frame.** The four `Date.now()` sites become injected `now`. | pi renders unchanged by construction — pi's own transport decodes pi's own frames, and the renderer is untouched | `conversation-state`, `conversation-host`, `conversation-stream`, acceptance |
| 7 | `refactor(daemon): every verb is an encoded request` | prompt/abort/respond/configure/describe/history go out through `encode` and resolve on `accepted`/`refused` — a refusal is the program's own sentence, not "pi refused the …". `DIALOG_METHODS`, `ASK_KIND_OF_METHOD`, `askerOf`, `secretAskOf`, `PiCommand`, `PiEvent` leave the daemon; `pi-rpc-client.ts` is **deleted**. | Same behaviour, different sentences on refusal — which is the point | `conversation-host`, `conversation-proxy`, acceptance |
| 8 | `refactor(daemon): the pager reads Tend's parts` | `conversation-pages.ts` — 475 lines that trim, defer and budget pi's blocks **by name** (`type === "text"/"thinking"/"toolCall"/"image"`, `record.role/content/summary/output/arguments`) — is rewritten against `ConversationItem`/`ConversationPart`. | Its own commit, its own bisect point | `conversation-pages`, `conversation-pages-renderer`, `session-transcript-pages` |
| 9 | `refactor(daemon): resting history is the transport's transcript` | `readRestingTranscript` keeps every bound and calls `transcript.select(lines, page)`. `PiSessionEntry`, `entryPathTo`, `transcriptRowsOf`, `forkMessagesOf` leave the daemon. | Identical bounds, identical failures, no child spawned to read a transcript | `conversation-history`, `conversation-pages`, acceptance |
| 10 | `feat(protocol,renderer): the stream carries events` | `progress{event}` becomes an exact-decoded `ConversationEvent`; `chat-session.ts`'s `applyEvent`/`applyDelta`/`entryFromMessage`/`reduceMessages` rewritten; `PiMessage` and `compaction-status.ts` deleted. | **Evidence, not construction.** Alone in its PR (§2.4) | `chat-session`, `chat-pages`, `chat-stream`, `packages/protocol`, `bun run test:ui`, the visual harness |
| 11 | `feat(renderer,kit): a dialog is an ask, not a sentinel` | `option-cards.ts` from `ask.kind`; `SessionSurface.tsx` sends `{kind:"text"}`; `FREEFORM_SENTINEL`/`isFreeformOption` leave protocol, kit and the context-view surface; `examples/contexts/brian/lib/ask-answer.tsx` moves in the **same commit**. | `check-types:examples` is the proof | `SessionSurface`, option-cards, board-stream asks, kit exports, context-view-surface |
| 12 | `feat: the hand line is an event, the rest are chips` | `HAND_STATUS_KEY` leaves the protocol; `CONVERSATION_SUMMARY_OPTIONAL_KEYS` drops `model`/`thinkingLevel`/`contextPercent` and gains `chips`; the three hostile summary decoders move together; persisted-summary migration accepts both shapes for one release. | Both shapes decode during an upgrade | the three decoders and their key-list pins, `print-line`, a migration test over a real pre-migration document |
| 13 | `feat: describe replaces the pi fact reads` | `agentInfo` → `{kind:"describe"}` merged into a standing `ProgramDescription`; `ConversationControlChange` → `{setting, value}`; the record's `configured` becomes `Record<string, unknown>` replayed setting-by-setting at revive for every `worn` setting; pickers built from `settings`. | Read-old/write-new document migration, tested against a genuine pre-migration document | `conversation-host` configure/revive, `board-stream` decode, state-document migration |
| 14 | `test(acceptance): the whole surface, twice` + `refactor(tend): transport is required` | `tend/testing` ships `fakeAgent()` — a real child script speaking a wire deliberately unlike pi's, written from the published interface alone. `tests/acceptance/conversation.test.ts` is parameterised over `[pi(), fakeAgent()]` across spawn, prompt (each declared mode), request/respond (select, permission, text, secret, freeform), configure (accepted **and** refused), await (SDK-01), transcript, revive, history paging. `transport` loses its `?`. The boundary gate lands in `tooling/check-boundaries.ts`: no pi vocabulary under `apps/daemon/src/conversations`, `apps/daemon/src/state`, `packages/protocol`. | The gate makes acceptance criterion 1 a check rather than a grep in a commit message | everything, plus the new boundary check |
| 15 | `docs: writing an agent adapter, beside writing a terminal adapter` | `docs/rebuild-plan.md` §10 gains the agent adapter next to `Terminal`: the interface, the purity-and-memo rule, the probe rule, the `stateDir` contract, the history rule, the ask policy, and the same copy-owned deal §9 gives the terminals. `docs/architecture.md` and this ticket record the amendments. | No code touched | `check-types` |

**Scope note, to be stated in the PR body:** `apps/daemon/src/agents/pi-extension.ts` and the
`PI_SHIM` in `agents/source.ts` **keep their pi names on purpose**. They are the shipped pi
adapter, named the way `tend/terminals` names zellij, and AG-01 adds a claude-code adapter
beside them. The boundary gate's scope is the three generic directories, not the tree.

---

## 6. Program mappings

pi is the reference. Claude Code is verified against the installed 2.1.273 binary. Codex and
OpenCode are from the research record — written to be falsifiable, and to be confirmed before
AG-02/AG-03.

### 6.1 pi — `pi --mode rpc --session <stateDir>/session.jsonl` (shipped, reference)

| `ConversationRequest` | pi frame |
| --- | --- |
| `prompt` (no mode) | `{type:"prompt", message, images?}` |
| `prompt{mode:"steer"}` / `{mode:"followUp"}` | `{type:"steer"}` / `{type:"follow_up"}`, or `prompt.streamingBehavior` |
| `abort` | `{type:"abort"}` |
| `respond{answer:{kind:"choice"}}` | `{type:"extension_ui_response", id, value}` — or `{confirmed}` for a confirm, from the ask's stored `detail` — then `{type:"get_state", id:"<commandId>#respond"}`, the proof read pi answers in stdin order; its payload is not spoken, and `accepted` means "pi consumed the answer", not "the dialog closed" (that is `answered`) |
| `respond{answer:{kind:"text"}}` on a freeform select | the sentinel `value`, then the follow-up `input` takes the words (ledger 269) |
| `respond{answer:{kind:"cancelled"}}` | `{type:"extension_ui_response", id, cancelled:true}` |
| `configure{setting:"model"}` | `{type:"set_model", provider, modelId}` |
| `configure{setting:"effort"}` | `{type:"set_thinking_level", level}` |
| `configure{setting:"compact"}` (action) | `{type:"compact"}` |
| `describe` | five reads: `get_state`, `get_session_stats`, `get_commands`, `get_available_models`, `get_available_thinking_levels`, ids `<commandId>#describe/k/5` |
| `history{cursor}` | `{type:"get_entries", since}` |
| `probe{history}` | `{type:"get_entries", id:"<commandId>#probe"}` — proves the modern surface; the page (the whole transcript, at every spawn and revive) is not spoken |

| pi frame | `ConversationEvent` |
| --- | --- |
| `agent_start` | `status{running}` |
| `agent_settled` | `status{idle}` **+** `settled{cursor}` |
| `compaction_start` / `compaction_end` | `status{busy:"compacting"}` / `status{idle}` + `settled` |
| `message_update` deltas (`text_start`/`text_delta`/`thinking_*`/`toolcall_end`, keyed on `contentIndex`) | `delta{part, op:"open"\|"append"\|"close"}` |
| `message_end` | `item{item, cursor?}` (pi cannot always name a durable id here — that is what `messageEntryIds: null` models today) |
| `tool_execution_start/update/end` | `delta` on a `tool` part; **memo** records the running tool |
| `extension_ui_request` (`select`/`confirm`/`input`/`editor`) | `request{ask}` with the kind folded here; **memo** ties the dialog to its asking tool |
| *(no frame — an asking tool ends)* | `answered{requestId}`, derived from the memo. **This is why `decode` is a fold.** |
| `setStatus` on the `hand` key / other keys | `statusLine` / `chips` (whole set, from the memo) |
| `setWidget` / `set_editor_text` / `queue_update` | `widget` / `draft` / `queue` |
| response envelopes to the five reads | `described{program, commandId}` for a `describe`'s reads; a `configure`'s read-back (`<commandId>#configure/2/2`) is the facts moving: `described{program}` with no command id, plus `chips`. The description's `chips` are the live chip set, extension status lines included |
| `tool_execution_end` | the memo keeps only how the call ended (`done`/`failed`) for the `message_end` that paints it; the output rides the `close` delta and the `toolResult` item, never the memo — three 120 KiB reads in one turn would otherwise cross the 256 KiB bound and retire pi mid-turn |
| *(none)* | `resume` — pi needs none: `--session <file>` makes the file the identity |

### 6.2 Claude Code — `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompts host` (**verified**, program two)

| `ConversationRequest` | Claude frame |
| --- | --- |
| `prompt` | a stdin `user` message; images as an `{type:"image",source:{type:"base64",media_type,data}}` block from `PreparedAttachment.base64` |
| `prompt{mode}` | none declared — `modes: []`, and the daemon refuses a mode no program declared. Messages sent mid-turn queue |
| `abort` | `control_request{subtype:"interrupt"}` |
| `respond` to a `can_use_tool` ask | `control_response` with `behavior:"allow"` (optionally `updatedInput`) or `behavior:"deny"`; the `request_id` comes from the ask's stored `detail` |
| `respond` to a `request_user_dialog` ask | `control_response` on that request's own id |
| `configure{setting:"model"}` | `control_request{subtype:"set_model"}` |
| `configure{setting:"permissionMode"}` | `control_request{subtype:"set_permission_mode"}` — values from `initialize`'s own list, never a Tend taxonomy |
| `configure{setting:"effort"}` / `outputStyle` | a `control_request` of the matching subtype (exact subtype to confirm at AG-01) |
| `describe` | **one** `control_request{subtype:"initialize"}` — answers `availableModels`, `availableOutputStyles`, `permissionMode`, `outputStyle` and the command list with **no model call** |
| `history{cursor}` | not on the live stream; resting history is the transcript file (§3) |

| Claude frame | `ConversationEvent` |
| --- | --- |
| `system` init / `commands_changed` | `described{program}` (merged), plus `resume{session id}` on init |
| `assistant` message begins | `status{running}` |
| `stream_event` → `content_block_start` / `content_block_delta` / `content_block_stop` (keyed on `index`) | `delta{part:index, op:"open"\|"append"\|"close"}` — a 1:1 map, which is why `ConversationDelta` is shaped this way |
| `assistant` / `user` (tool result) whole message | `item{item, cursor: uuid}` — Claude hands over a uuid immediately, so the cursor is never absent |
| `result` | `status{idle}` **+** `settled{cursor}` |
| `compact_boundary` | `status{busy:"compacting"}` then `status{idle}`; the boundary itself is a `note` part |
| `control_request{subtype:"can_use_tool"}` | `request{ask:{kind:"permission", options: the program's own verdicts, detail: {request_id, tool, input}}}` — **blocks the tool with no timeout of its own**; §4.4 is the policy |
| `control_request{subtype:"request_user_dialog"}` | `request{ask:{kind:"select"\|"text", expiresAt: from its own `timeout_ms`}}` |
| `control_cancel_request` | `answered{requestId}` — the program withdrawing its own question |
| `control_request{subtype:"hook_callback"\|"mcp_message"}` | refused by this adapter in SDK-03; MCP is a later refinement (Brian's decision) |
| `active_goal`, `autocompact_state`, anything else | `{events: [], memo}` — the load-bearing rule, tested per adapter, including that a duplicate frame is idempotent since `described` merges by key |

Resume: `resume{sessionId}` persisted on the record; `command({resume})` returns
`--resume <id>` (`--fork-session` when SDK-02 branches from a cursor). Without the opaque
`resume` cursor, **AG-01 cannot revive a Claude Code conversation at all.**

### 6.3 Codex — `codex app-server`, JSON-RPC over stdio (**from the record**, program three candidate)

**As built (AG-02, 2026-09-16, `claude/agent-codex`).** The table below was the record's guess;
what shipped is pinned to the protocol's sources (`codex-rs/app-server-protocol`, `codex-rs/history`,
`codex-rs/rollout` on `openai/codex` main), **not to a recording** — no `codex` binary was on the
path. Corrections to the table: the framing is newline-delimited JSON with no `"jsonrpc"` field
(the server's own words), so `framing: "ndjson"` carries it and no second framing landed; the
approval methods are `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`
and `item/tool/requestUserInput` (server→client JSON-RPC requests answered on their own id), not
the v1 `execCommandApproval`/`applyPatchApproval`; there is no async-question notification —
questions are blocking server requests; `serverRequest/resolved` is the program withdrawing one;
the thread id and the rollout path (`Thread.path`) are the identity; `thread/read` with turns is the
live history and the rollout file the resting one; `thread/compact/start` is the compaction. The
decisions are §9.49–9.62; `docs/agents/codex.md` names what only a recording can settle.

Sources: [oneryalcin's app-server guide](https://gist.github.com/oneryalcin/ee2c27e2d8aa040da8fbe7eebcc2ecea),
[Promptfoo's provider docs](https://www.promptfoo.dev/docs/providers/openai-codex-app-server/).
JSON-RPC is not ndjson; the child arm needs a `framing: "jsonrpc"` value or a shim that
frames JSON-RPC as one object per line — decide at AG-02.

| `ConversationRequest` | Codex method |
| --- | --- |
| *(spawn)* | `initialize`, `initialized`, then `thread/start` or `thread/resume` |
| `prompt` | `turn/start` |
| `prompt{mode:"steer"}` | `turn/steer` |
| `abort` | `turn/interrupt` |
| `respond` to a blocking approval | the JSON-RPC **reply** to the server→client request `execCommandApproval` / `applyPatchApproval` — `accept` / `decline` / `cancel`, on the id from the ask's stored `detail` |
| `respond` to an async question | a **new user message** — no pending RPC exists. The adapter tells the two apart from the stored `detail`, which is exactly why `respond` carries it |
| `configure{setting:"compact"}` | `thread/compact` |
| `describe` | `config/read`, `account/read` |
| `history` | `thread/list` / the thread's own items |

| Codex notification | `ConversationEvent` |
| --- | --- |
| `turn/started` / `turn/completed` | `status{running}` / `status{idle}` + `settled` |
| `item/started` / `item/completed` | `delta{op:"open"}` / `item` |
| `item/agentMessage/delta` | `delta{op:"append"}` |
| `item/reasoning/textDelta`, `summaryTextDelta`, `summaryPartAdded` | `delta` on a `thinking` part |
| server→client `execCommandApproval` / `applyPatchApproval` | `request{ask:{kind:"permission", detail:{jsonrpc id, …}}}` |
| an async question notification | `request{ask}` with a synthesised `requestId` and a `detail` marking it async |
| *(thread id)* | `resume{threadId}` |

**The trap to design for now, not discover later:** Codex's async questions arrive as
notifications *while the turn keeps running* and are answered by sending a new user message,
with no pending RPC. They can outlive the turn and a daemon restart. That is precisely why
`answered` means "this question is no longer pending" and never "the program replied", and
why the pending-ask ledger is durable rather than in the memo.

### 6.4 OpenCode — two shapes, one of which this ticket does not cover

Sources: [OpenCode ACP docs](https://opencode.ai/docs/acp/),
[sst/opencode ACP internals](https://deepwiki.com/sst/opencode/7.4-agent-client-protocol-(acp)),
[an OpenCode HTTP-adapter issue](https://github.com/miclip/conclave/issues/217).

**(a) `opencode acp` — stdio JSON-RPC (Agent Client Protocol). Fits the child arm; take this
one now.**

| `ConversationRequest` | ACP method |
| --- | --- |
| *(spawn)* | `initialize`, `session/new` (may declare `mcpServers` in the same handshake) |
| `prompt` | `session/prompt` |
| `abort` | `session/cancel` |
| `respond` | the reply to `session/request_permission` |
| `describe` | the `initialize` capabilities answer |

| ACP notification | `ConversationEvent` |
| --- | --- |
| `session/update` → `agent_message_chunk` | `delta{op:"append"}` |
| `session/update` → tool call start/update | `delta` on a `tool` part |
| `session/update` → turn end | `status{idle}` + `settled` |
| `session/request_permission` | `request{ask:{kind:"permission"}}` |
| *(session id)* | `resume{sessionId}` |

**(b) `opencode serve` — HTTP + one global SSE `/event` stream, HTTP Basic auth, one
long-lived process serving many sessions; permissions replied at
`POST /session/{id}/permissions/{permissionID}`, events `permission.asked` /
`permission.replied`. This breaks not only the framing but the daemon's one-child-per-
conversation custody model.**

This is why `transport` is a discriminated union from commit 1. The reserved second arm,
sketched and **not shipped here**:

```ts
// Reserved. Named now so adding it is additive; deliberately NOT the
// "adapter owns its own process and ids" shape (see §8).
export type ServiceTransport = {
  readonly kind: "service"
  /** The daemon still owns the process: one shared long-lived child per
   *  machine + endpoint, spawned and retired by the daemon's custody rules. */
  service(input: { stateDir: string }): { executable: string; args: string[]; env?: Record<string, string> }
  /** Which HTTP call this request is, as data. The daemon makes it. */
  request(r: ConversationRequest, ctx: { commandId: string; session?: unknown }): { method: string; path: string; body?: unknown }
  /** One SSE line in, events out — the same fold, the same memo rule. */
  decode(event: unknown, memo: unknown): { events: readonly ConversationEvent[]; memo: unknown }
  open(input: { resume?: unknown }): { path: string; body?: unknown }
}
```

The daemon keeps custody, the bounds and the ids in both arms. The adapter never holds a
socket, a process or a Deferred.

---

## 7. Risks, named

1. **Commit 10 is the largest risk in the branch** and its safety is evidence, not
   construction (§2.4). Mitigated by pinning pi's decoder against the recorded `fake-pi`
   tape in commit 4, before the daemon changes, and by the merge condition.
2. **The memo puts program-authored state in the daemon's heap.** A buggy or hostile adapter
   can grow it. The cap must be chosen before the first user adapter exists, with no data
   about what a legitimate memo weighs (§1.7).
3. **The `stateDir` migration touches persisted user documents** and the remote-state
   migration path. A wrong migration loses the pointer to a real transcript on the daily
   driver. Mitigated by derivation-not-move plus dual read; the remote half is only truly
   exercised against a real remote home.
4. **Removing `FREEFORM_SENTINEL` and `isFreeformOption` breaks a published surface** —
   `context-view-surface.ts:294-295` lists them for authored view code, and they are
   re-exported from `tend` and `tend/kit`. In-repo callers move in commit 11; anything Brian
   has written outside this repo breaks at context load (§9.7).
5. **The probe's meaning weakens** from "six pi reads succeeded" to "the child answered
   `describe`". Typing the probe to the two read verbs recovers some of it; an adapter can
   still extend its list with `history`. Watch the first Claude Code adapter for exactly
   this.
6. **Mail delivery depends on pi's `followUp`** to speak into a running turn. A program that
   declares no modes must either accept a prompt mid-turn or have mail hold its watermark —
   correct, but it changes *when* mail lands, and the mail-delivery suite asserts today's
   pi-shaped retry.
7. **SDK-02 lands with this.** `chips`, `program`, one-setting-per-call `configure`,
   `from.cursor` branching and the removal of `sessions.fork`/`agentInfo` are load-bearing
   for commits 5, 12 and 13. If SDK-02 slips, those commits either carry its shapes anyway
   or the glance drifts between branches (§9.8).
8. **Correlation moves into the adapter.** An adapter that forgets to echo a `commandId`
   turns every request into a timeout rather than an error. `transport-client.ts` must fail
   loudly on an un-echoed id **at probe time**, where it is cheap to diagnose.
9. **The two-adapter acceptance run lengthens the alpha gate** REL-02 just shortened (§9.9).

---

## 8. Refusals — decisions, recorded

Taken from the t3code worked example's architecture and **declined**, with reasons. These
belong in the PR body: a refusal is a decision.

- **The adapter-as-runtime shape** — a stateful Layer owning its own child, its own ids and
  its own Deferreds. In Tend the adapter is user-owned droppable code and the daemon owns
  custody: the LF-only 32 MiB splitter, process-group retirement, the exit-proof law. An
  adapter that owns a process owns none of those and would have to re-implement all of them,
  correctly, in every copy a user edits.
- **`@anthropic-ai/claude-agent-sdk` as the transport for the child arm.**
  `pi-rpc-client.ts`'s own header states the law: importing a vendor's TypeScript lets that
  vendor's upgrade reach into the daemon's type graph. `check-deps` exists to stop exactly
  that closure. Tend types what it sends exactly and reads what arrives tolerantly.
- **A four-mode permission taxonomy.** The installed binary ships six modes; OpenCode ships
  `once|always|reject`; Codex ships accept/decline/cancel. Tend minting its own would be
  Tend defining a workflow concept. Permission modes are a declared `ProgramSetting` the
  program words itself, with three reserved ids and a documented always-ask fallback (§1.5).
- **Hidden-git-ref checkpoints and revert in core.** Workflow. Belongs in context actions.

---

## 9. For Brian

### Recommendations with reasoning — not open questions

**9.1 `item`, `delta` and `request` carry Tend's reading vocabulary.** The ticket writes
`unknown`. All three independent designs concluded that cannot satisfy the ticket's own
acceptance criterion 2 — with `item: unknown`, either `fakeAgent()` must emit pi-shaped items
(making the transport pi-shaped by accident, the exact failure the ticket exists to prevent)
or its transcript paints blank and the pi-shaped reduction stays in `chat-session.ts`. That
convergence is evidence. **Recommendation: Tend owns the reading skeleton — voice/role +
parts + ask kind — and the program keeps its own object in `detail`/`body` for
program-supplied views (CFG-01).** Same posture `ConversationAsk` already takes and the same
deal draws get. If this is overruled, the daemon half of SDK-03 still lands and the renderer
half cannot; say so before commit 10, not after.

**9.2 `ConversationAnswer` is closed.** SDK-02 says `respond`'s `response` is `unknown`.
But the desk builds that value, and an open `unknown` is precisely what keeps
`FREEFORM_SENTINEL` alive at `SessionSurface.tsx:535`. Recommendation: SDK-02's `unknown`
yields here.

**9.3 `--permission-prompts host` is Claude Code's approval channel.** Verified on the
installed binary and its default. It keeps approvals inside the transport, with no second
process and no second trust path — which is exactly Brian's decision that agent prompts
become Tend `request` events. Recommendation: decided.

### Genuinely open

**9.4 Claude Code's `CLAUDE_CONFIG_DIR`.** Pointing it at `<stateDir>/claude` makes the
transcript read work (§3) but isolates Brian's `claude` login from Tend's sessions. Three
options: relocate the whole config dir and have the adapter seed auth; leave it alone and
give the transcript reader a second declared root outside `stateDir`; or accept that Claude
Code's resting history reads empty until revived. Needed before AG-01, not before SDK-03.

*Settled (2026-09-21, the adapter step that follows §9.42): option two.* The launch sets no
`CLAUDE_CONFIG_DIR` of its own; the child keeps the home its captured environment names — an
explicit `CLAUDE_CONFIG_DIR`, else `HOME/.claude`, each relative value resolved against the
child's canonical working directory — so the person's own login is reused. The adapter
declares `<resolved config>/projects/<cwd slug>` as the session's one read root, never the
whole home. `command` overrides neither `HOME` nor `CLAUDE_CONFIG_DIR`, and refuses clearly
when the captured environment names no home at all.

**9.4a The tagged provider resume for a legacy private home.** A record written while the
home was private ran with `CLAUDE_CONFIG_DIR=<stateDir>/claude`; its `resume` is
`{sessionId, cwd}`, the same shape a new record speaks, so a revive cannot tell from it alone
which home to reopen. Instead of widening the generic launch schema, the provider resume
carries one optional field — `resume.configDir`, the exact `CLAUDE_CONFIG_DIR` that
incarnation ran with. `command` points the child back there when the field is present, unless
the captured environment already authored an explicit `CLAUDE_CONFIG_DIR` (which always
wins); a new record is never tagged, since its home is the environment's. A migration that
stamps `configDir: "<stateDir>/claude"` onto an existing record restores both its revive and
its resting read; the old files themselves are never deleted or migrated.

**9.5 Does `compacting` leave `CONVERSATION_STATUSES` here or in SDK-01?** Verified still
present at `wire-vocabulary.ts:250`, while SDK-01 already lists four. This decides which
document is right and where the migration lands.

**9.6 pi's `/fork`.** Replacing the active session file at a chosen entry has no home in the
six verbs. A seventh verb, a `configure` action whose value is a cursor, or a pi-only
affordance the card offers when `describe` declares it? Leaning on the third — but it changes
what the fork gesture is allowed to assume, and SDK-02's `spawn({from:{session,cursor}})`
implies a branch is a new conversation with its own `stateDir`, which changes what fork does
to the file on disk.

**9.7 A deprecation release for `FREEFORM_SENTINEL` / `isFreeformOption`, or break authored
views now** on the grounds that the sentinel was always pi's private string?

**9.8 Does SDK-02 land in this branch or before it?** Several commits carry its shapes either
way.

**9.9 Is the two-adapter acceptance run part of the fast gate, or a separate pre-merge job?**

**9.12 The `stateDir` rename at first revive (§4.1).** A conversation revived under the new
daemon moves to `<conversations>/<id>/session.jsonl` and is not found by a downgraded 0.1.8.
The alternative — keep old records on their old path forever and give `command()` a
per-record file hint — puts `sessionFile` back into the interface the ticket removed. Rename
at revive is the recommendation; say so before commit 5 if the downgrade path matters more.

**9.13 `respond` is a round trip now.** Today `respond` is fire-and-forget
(`conversation-host.ts:1771` `notify`) and the card closes at once. Through the transport it
resolves on pi's answer to the proof read — immediate when pi is alive, a 30-second refusal
when it is wedged. Commit 10 must close the dialog on `answered` (or optimistically on send),
never on the request's outcome, or a wedged pi holds a card the person already answered.

**9.11 Silencing modes in user-supplied launch args.** Resolved 2026-09-20: the `args` a user
writes into their own `claudeCode({ args })` pass through byte-for-byte, provider-owned
permission and sandbox flags included. Permission policy is the provider's (§4.5), so the
shipped adapter neither inspects nor refuses it; a context file is the user's own decision.

### Decided in SDK-03 stage 3 (2026-09-16) — listed for Brian to overrule

The cut-over landed commits 5, 6, 7 and 9 as one commit, with 12's `HAND_STATUS_KEY` half,
14's acceptance parametrisation and boundary gate, and 15's §10 doc: 5 through 9 are
entangled through fork, revive and the record's shape, and an intermediate state would
have needed throwaway code minting pi's resume shape in the daemon. What that commit
decided beyond the design as written:

**9.14 `transcript.file(stateDir, resume?)`.** `file(stateDir)` alone cannot name a forked
pi file (`session-fork-<n>.jsonl` beside `session.jsonl`) nor Claude Code's
`<home>/projects/<slug>/<session-id>.jsonl`; `file` takes the same two facts `command`
takes. The daemon refuses a name outside the directory and reads only a regular file.

**9.15 Fork is the `fork` configure action, its value a cursor** (§9.6 option 2, taken as
the interim): pi's adapter encodes `{type:"fork", entryId}` with a `get_state` read-back,
every `get_state` answers `{kind:"resume", resume:{sessionFile}}`, the record persists the
resume, and `pi().command({stateDir, resume})` opens the file it names when that file is
directly inside `stateDir`. A revive re-derives the launch through `command()` only when the
program is at hand (its context running and declaring the same program id) — the session
host hands it over — and runs the recorded launch verbatim otherwise. A configured record's
fork persists only the resume, because its launch is re-derived through `command()` whenever
the program is at hand; no newly derived, secret-bearing executable, argv or environment is
written down. A raw legacy record has no such re-derivation, so the pending seamless fork
work must give it a durable branch that neither stores those derived commands nor lets the
verbatim path reopen the original file; this build refuses that fork until then.

**9.16 `modes[].queued?: true`.** Mail delivery needed one fact the design's `modes` did not
carry: which mode lands a message after the running turn. A mode marked `queued` is the
one the daemon delivers committed mail through mid-turn; a program declaring none holds
mail until the turn ends (the watermark stays back, as §7 risk 6 said).

**9.17 `ProgramDescription.detail?: unknown`.** The renderer's guidance line and the live-pi
verification read pi's raw `get_commands` (`source`, `location`, `sourceInfo`); Tend's
`commands` carry none of it. The description carries the program's own palette in `detail`,
the same deal an item and an ask get; the legacy `agentInfo` answers it when present.

**9.18 The wire until commit 10 is a projection.** `apps/daemon/src/conversations/legacy-wire.ts`
builds today's snapshot (`messages` as each row's `detail`, `pendingRequests` as each ask's
`detail` or a shape built from the ask, `model`/`thinkingLevel` from the reserved settings,
`stats`/`statusLines` from the chips) and resolves today's verbs (`{value}|{confirmed}|
{cancelled}` against the ask's own options; `{model}|{thinkingLevel}|{compact}` onto the
reserved ids, a model spelt `provider/modelId`). It reads Tend's own vocabulary and the
opaque `detail`, never a program's word, and it leaves with commits 10, 11 and 13. Two
readings it makes are worth ruling on: the glance's `contextPercent` (and the wire's
`stats`) come from the chip labelled `context` when its value is a percentage, until SDK-02
puts chips on the glance; and `busy` — any word — reads as the wire's `compacting` until
§9.5 shortens the status list.

**9.19 A resting read needs the program's transport.** The transport lives on the program
object a context declares. A resting transcript is read through the program its context
declares (id match), else through a transport this daemon has seen for that id (a spawn,
revive or fork); a conversation whose program no context has declared since the daemon
booted reads empty until its context loads, and cannot be revived until then (a speakable
refusal names the program). `tend/testing`'s `fakeAgent` is refused inside a running context
by design, so the acceptance suite declares it from a copy of the module beside the context.

**9.20 The wire's `prompt.mode` and `configure.model.provider`.** `mode` is any string the
program declared (SDK-02's shape; the daemon refuses an undeclared one with the program's
words), and a model's `provider` may be empty for a program whose models belong to none —
both small loosenings of today's closed wire that SDK-02 replaces whole.

**9.21 `transport` is required on `AgentProgram` now** (commit 14's second half): every
in-repo program declares one, and a program without one is refused where it is written.
`AgentProgram.command` takes `AgentLaunchInput` (`stateDir`, `files`, `resume`).

**9.22 Review fixes on the cut-over (2026-09-16).** Five findings on the branch, and what
each decided: (a) a resting read whose context does not hand back the program (mid-reload, a
failing `tend.context.ts`, a changed `agent:`, an archived record under a gone context) is
shaped through the transport this daemon has seen for the record's program id, and reads
empty before one — never a raw failure. (b) The settle reconcile sends `describe` beside
`history` (the old `readAgentFacts` on every settle, generically): pi pays five reads per
settle instead of two; a program whose facts never move answers cheaply. (c) `compact` and
`fork` join the reserved setting ids (five now, §9.15 made permanent): `fakeAgent()` implements
both, and the acceptance suite exercises both against both programs. (d) The wire's queue
sorts by the transport's declared `modes[].queued`, carried on the state, never by a mode's
id; the wire's pending request is built from the ask alone (`id` = `requestId`, the wire's
own freeform marker when the ask takes words), the ask's `detail` is never read; `steer` and
`follow_up` are gate vocabulary. (e) pi's `resume` names its file by NAME inside the
`stateDir` it is handed (`piSessionFileOf` keeps the last path segment), so a migrated record
resumes its branch with the resume untouched; the migration's directory arm refuses a launch
naming another conversation's home under the same root, and validates the moved directory
whole. Two consequences worth a ruling: a fork now owns both epochs while it commits (the
entry's own summary writes carry the next one), and an older record moved into a state
directory at revive drops its `resume` (the daemon renamed the file itself).

### Decided in SDK-03 stage 4 (2026-09-16) — listed for Brian to overrule

Commits 8, 10, 11, 12's renderer half, 13 and 15 landed as one commit: the stream carries
events, `legacy-wire.ts` is gone, and `packages/renderer` paints Tend's vocabulary.

**9.23 The wire is the vocabulary.** `packages/protocol/src/conversation-wire.ts` carries
`ConversationSnapshot` (rows `{ item, cursor?, preview? }`, `busy`, `chips`, `queue`, `modes`,
`statusLine`, `program`) and `ConversationProgressEvent` (status · settled · item · delta ·
request · answered · statusLine · chips · draft · queue · exited · interrupted), with hostile
decoders at the client. `sessions.transcript` answers the same rows; `sessions.respond` is
`{ id, requestId, answer: ConversationAnswer }`; `sessions.configure` is `{ id, setting,
value: string | null }` against the declared settings (`compact` with `null`; `fork` refused
as a `configure` — it keeps its own verb). The SDK's `ConversationResponse`,
`ConversationControlChange` and `ConversationForkMessage` are gone; authored contexts in
`examples/` moved with them.

**9.24 `sessions.agentInfo` stays, for authored contexts only.** The examples' worker
delegation validates a model choice and a thinking level through it; the daemon builds it
from the program's description (`program-palette.ts`: the `model` setting's choices split on
`provider/modelId`, `effort`'s choices as levels). The renderer no longer calls it. Retiring
it is SDK-02's or a later ticket's call.

**9.25 Preview facts ride beside a row, never inside the item.** `ConversationPreview
{ omitted?, fingerprint?, submittedFingerprint? }` is the pager's, so an item is always the
program's whole reading; the renderer's fold reads the row.

**9.26 The card stays until the daemon acknowledges (§9.13).** `SessionSurface` marks the
request sending locally the moment `respond` is sent — synchronously, before the await — and
keeps the ask visible with **Sending…** and its controls disabled until the daemon answers.
Only the acknowledged `respond` records the answered receipt; a refusal leaves the ask open
for retry, and a wedged program's 30-second refusal reaches the frame, not a closed card. A
new epoch forgets the old child's sending and answered state whole.

**9.27 The `configured` record is not migrated.** A record's `configured
{ model: { provider, modelId }, thinkingLevel }` keeps its shape; `wornChanges` maps it onto
the reserved `model` / `effort` settings at every revive and `configure` writes it back in the
old shape. One release later the record can carry `{ setting: value }` directly.

**9.28 A bare yes or no answers a permission** — *superseded by §9.34.* The host resolved a
`choice` by the option's value or its label, and — for a permission ask only — `yes` / `no`
onto the first and second options. That is a permission taxonomy by ordinal position, which
§8 refused: against Claude Code's allow / allow-always / deny a bare "Allow" would land on
whichever verdict the adapter listed first. Where a program takes words (`allowFreeform`), a
`choice` naming none of the options is still sent as the words.

**9.29 Two authored-surface breaks taken now, no deprecation release (§9.7).**
`FREEFORM_SENTINEL` / `isFreeformOption` leave `tend/kit` and the protocol (they are pi's
private string, now inside `pi-transport.ts`); the glance's `ConversationAsk` says
`allowFreeform` instead, and carries a permission's two options. The kit's
`ConversationFooterProps` become `{ modelValue, effort, chips, statusLine }` beside the old
`model` / `level` / `facts` (an authored footer reads the chips); `ConversationActivityProps`
carry `{ status: "running" | "busy", word }` and the tail loader prints the program's own
busy word.

**9.30 `busy` is a word on the snapshot; `compacting` is still a wire status (§9.5).** The
renderer's run pill prints `busy` (the program's label for its `compact` setting, else
"compacting") and matches on nothing; the status list is left for SDK-01 to shorten.

**9.31 `ConversationAskRequest` is not folded into the glance's `ConversationAsk`.** The
request rides whole on the stream and the transcript (`pendingRequests`); the glance keeps its
own clipped row. The glance's `options` are exact `{value, label}` records: `value` is the
program's token, carried whole, and only `label` is clipped to a glance line. An answer names
the value, never the clipped label (§9.34). A document written before this carries the bare
labels at schema 2; the 2 → 3 rung drops the options from that one ask and leaves the rest, so
the record restores with no ask and the desk opens until the program's next replay reconstructs
exact identities — no value invented, no verdict guessed.

**9.32 The renderer's guidance line reads `program.detail`.** pi's `get_commands` palette
(`source`, `location`, `sourceInfo`) is what "which skill guidance is registered" is drawn
from; a program without that detail draws no guidance line rather than a wrong one. `/reload`
stays a renderer-local command over `controller.reload()`.

**9.33 The examples read Tend items.** `worker-diagnostics.ts` reads a turn's outcome from the
agent item's notes (`aborted` → cancelled, `system` → failed with the note's text), the model
and effort from the resting `chips` (since §9.35: from the reserved settings); `conversation-naming.ts` excerpts roles and parts. No
authored code under `examples/` reads a program's message shape.

### Decided in the review of stage 4 (2026-09-16) — listed for Brian to overrule

Nine findings on the stage 4 commit; what each decided:

**9.34 Verdicts are the program's; nothing resolves by label or position.** `answerOf`
matches a `choice` only when exactly one of the ask's options has that `value`. Nothing
resolves by a label, by the label as the glance clipped it, or by position — so a bare "yes"
is a verdict only where the program lists an option whose value is `yes`, and an option value
two options share is ambiguous and refused. A choice that names no option is refused, never
taken as words: words go only where the ask takes them — a `text`, a `secret`, or a freeform
`select`. The glance's `options` carry the program's exact value beside its clipped label
(§9.31), so a row answers by the value the program listed. The examples'
`answerIn({ confirmed })` is refused for a program's dialog and the conversation card draws a
permission's verdicts exactly as it draws a select's options — every one, in the program's
order, no ✓/✕ of Tend's; a glance with no options sends the person to the desk. `fakeAgent()`'s
permission lists three verdicts with the refusal first and one label longer than a row, so
the positional convention cannot pass the suite; the acceptance suite answers it by the
option's value, and runs select, freeform, text and secret against both programs (fake-pi
grew the three dialogs).

**9.35 Chips carry an optional reserved id.** `ConversationChip { id?, label, value }`;
`RESERVED_CHIPS.context` is the one chip Tend reads (its percentage from anywhere in the
value). Labels are never matched on: the composer's model and effort come from the reserved
settings alone (`chat-session.ts` lost `chipOf`; `print-line.ts` lost `COMPOSER_CHIPS` and
prints every chip), pi's adapter no longer chips its model and effort, and a resting read
mints text settings — `{ id: "model", kind: "text", value: <label> }` — instead of chips (a
resting card wears the label and offers no picker, as before; `modelValue` is the label
there). The examples' `worker-diagnostics` reads the settings. **For a ruling:** the resting
text setting is a small lie (label as value); the alternative is the record keeping the
model's value beside its label, which SDK-02's glance chips would settle anyway.

**9.36 `worn` is honoured.** The record's `configured` gains `settings?: Record<id, value>`
beside the unchanged `model` / `thinkingLevel` (§9.27 stands): a `configure` of a setting the
standing description declares `worn` is recorded by id once accepted, and `wearConfigured`
replays model, effort, then every recorded setting at spawn and revive. At rest (no
description at hand) only the two reserved choices are recorded, as before. `fakeAgent()`
declares a worn `permissionMode` and the host suite proves it comes back on revive.

**9.37 The seam decodes every event.** `conversation-event.ts` checks each event an
adapter's `decode` produces — the wire's own decoders for the shapes the wire carries, the
SDK's published shape for the rest — and the driver drops a malformed one with a bounded
diagnostic (`MALFORMED_EVENT_REPORTS`) and goes on; an unknown key is refused as the
renderer's exact decoder would refuse it, so no adapter bug becomes a dead conversation.
`detail`, `resume` and a description's `detail` are not read.

**9.38 `/reload` is the program's command.** `controller.reload()` sends `/reload` only when
the program's `commands` declare `reload` (`RELOAD_COMMAND`), and refuses off the wire
otherwise; it left `LOCAL_COMMANDS`, so the palette lists it from the program's description
like every other command. §9.32's "renderer-local command" meant the guard (settle, not busy),
not the sentence.

**9.39 The print line's facts are back, as chips.** pi's adapter cuts its session stats into
`context "41.2k / 1m (4%)"` (the reserved id), `cost "$0.12"` and `cache "40%"`, so the desk
reads what it read before the branch. **For a ruling:** an extension's status lines (`lsp
LSP Inactive`) now stand on the line beside them rather than behind ⋯ — the line prints every
chip and cannot tell a status line from a stat; ⋯ holds the hand line. If the ⋯ split is
wanted back, a chip would need a second reserved mark ("minor"), or the pi adapter a second
event; neither taken here.

**9.40 The deleted pager test is back.** "two identical oversized sends stay two rows" was
translated to `user(spoken)` and stands beside "two long prompts that open alike".

**9.41 The provider catalog is a public list the machine refines.** `AgentProgram` gains an
optional `label` — one non-empty trimmed line — and `local(...)`/`ssh(...)` accept an optional
`agents` array beside the single `agent`; every program is validated by the same check that
guards `agent`, a duplicate id within `agents` or between `agent` and `agents` refuses, and the
declaration keeps a frozen copy of the caller's array while holding the programs by identity.
`tend/agents` exports `SHIPPED_AGENT_CATALOG` — this branch's one entry is `pi()`, labelled
**Pi** — and the generic `agentProgramsFor({ agent, agents })`: the shipped list in shipped
order, then each custom entry replacing its same-id shipped program in place or appending in
authored order, then `agent` doing the same; a same-id custom/default pair refuses, including
for a caller that bypassed the machine constructors. Configured programs are returned by
identity and the result is frozen. No availability, launch or provider policy is decided here,
and nothing is wired to the daemon or a dropdown yet.

**9.42 The common transcript authority is captured, not inferred (§9.4 settled).** A program
protects a provider home with an optional synchronous `transcriptRoots({stateDir, cwd,
environment})`, handed the frozen final child environment: the captured inherited base, the
program's derived `command().env`, the author's explicit session overrides, the adapter PATH
policy and the Tend credential. `command` is handed only the captured inherited base overlaid
with the author's (or the legacy record's) explicit env; the derived env, PATH policy and
credential are layered onto that same captured base afterwards, so the two callbacks do not
receive the same assembled object. Neither re-reads `process.env` — both derive from the one
initial snapshot. `cwd` is not the authored string: at each spawn and revive the daemon
snapshots its own working directory synchronously before the first await, resolves a relative
authored `cwd` against it (an omitted one selects it), canonicalizes once through its aliases,
and hands the same directory to the child and to this callback; the durable launch keeps the
authored `cwd` verbatim. A missing, non-directory or unresolvable directory refuses before
`command`, this callback, the child or any durable record. The daemon validates the declaration
before the durable record or child (at most eight normalized absolute paths, each
≤ 4096 UTF-8 bytes, no NUL, no
duplicate, never the filesystem root; no depth rule and no blanket HOME rejection, because a
trusted author chooses the read scope and generic validation cannot prove a directory
semantically narrow), then captures each root once: an existing alias is resolved with
`realpath` and only the canonical target is stored, so retargeting the alias later cannot
widen the read; a missing root climbs to its nearest existing directory (which must be a
directory) and keeps the validated descendant; ordinary macOS `/var` → `/private/var` aliases
survive. A canonical root inside the canonical state directory persists as
`{kind:"owned", relative}` (root === stateDir is `relative: ""`), anything else as
`{kind:"external", anchor, device, inode, relative}` with the decimal bigint stat identities.
No provider branch and no provider label: the record keeps one `transcriptAccess:
{epoch, roots}` in the conversation run, bound through the existing session/run/summary epoch,
with a closed decoder and a schema rung (`4 → 5`, a no-op for older documents, which restore
with no grant and therefore stateDir-only behavior). Each successful trusted spawn or revive
replaces the whole grant at that incarnation's epoch; a native fork rebinds the unchanged grant
to `summary.epoch + 1`; a revive that fails after the durable write but before adoption
restores the prior locator, resume and roots bound to the resulting resting epoch.
`transcript.file` is what a resting read invokes to locate the transcript, and it gains an
optional third argument — the canonical intended paths in declared order — while old
two-argument callbacks stay valid. The `transcriptRoots` declaration callback is never invoked
during a resting read: the grant is reconstructed from the stored descriptors alone. At read
the daemon validates the epoch and the pinned anchor first, reconstructs owned roots against
the current state directory, walks the intended descendant segment-by-segment refusing any
symbolic link, admits a file only under the state directory or one captured subtree, and
verifies the `O_RDONLY|O_NOFOLLOW` descriptor's dev/ino against the observed regular file,
revalidating anchor and containment before consuming it through the existing bounded joined
stream. Missing legitimate data is empty; a replaced anchor, symlink escape, malformed grant,
permission or I/O failure refuses explicitly; the row/byte caps, deadline and teardown are
unchanged. Same-host state-directory cutover rebases owned roots through the state directory
and carries external descriptors verbatim (revalidated on read); no new cross-host transfer;
cleanup owns only the state directory and launch files, never a read grant. This settles §9.4
option two for Claude Code without a provider branch; the adapter that declares the root ships
separately.

### Decided in the review of AG-01 (2026-09-16) — listed for Brian to overrule

Eight findings on the Claude Code commit; what each decided, with the recordings that
settled them (`claude-code-transport.fixtures.ts`: the approvals tape, the resume tape, the
hooked session that produced no frame).

**9.43 `decode` reads no clock; `request_user_dialog` is gone.** The one wall-clock read in
the adapter (`expiresAt` from `timeout_ms`) is deleted with the branch that held it: the
installed binary's own schema says a `request_user_dialog` is sent only to a host that
declared `supportedDialogKinds` at `initialize`, which Tend never does, so the branch could
not run. §4.4 stands as written — `ConversationAskRequest.expiresAt` remains for a program
that speaks a deadline — but no shipped adapter mints one, and if one does the deadline must
come from the frame, never from `Date.now()`.

**9.44 A control request Tend does not serve is refused, never ignored.** `ChildTransport.
decode` may answer `reply?: readonly unknown[]` beside its events: frames the daemon writes
to the child at once, unread (`transport-client.ts`). Claude Code's adapter uses it for every
control request but `can_use_tool` — `hook_callback`, `mcp_message`, a subtype a later binary
adds — answering with the program's own error-shaped `control_response` (which 2.1.273 logs
as "settled with a non-answer; treating as no opinion" for a hook) and printing a note in
Tend's voice on the transcript. Control frames are read before the subagent gate, and a
`can_use_tool` naming no tool is still an ask. Recorded: a Task subagent's Bash approval
arrives with no `parent_tool_use_id` on the frame and the subagent's `agent_id` on the
request; a `PreToolUse` command hook in the working directory's `.claude/settings.json` ran
inside the program and reached the pipe not at all — settings-file hooks never become
`hook_callback`, which exists for hooks a host registers at `initialize`. **For a ruling:**
`reply` is an additive field on the interface the ticket states; the alternative — a
`ConversationEvent` the daemon turns into a write — would put a program's frame in an event.

**9.45 `args` pass through as supplied (superseded 2026-09-20).** The earlier rule refused
`--permission-mode`, `--permission-prompt-tool`, `--permission-prompts` and
`--dangerously-skip-permissions` in `claudeCode({ args })`, because the program reads the last
occurrence and each would have walked around a `permissionMode` refusal. With permission policy
provider-owned (§4.5) there is no refusal to walk around: `args` are passed byte-for-byte,
provider-owned permission and sandbox flags included. Permission *rules* — `--allowedTools`,
`--settings` with `permissions.allow`, the working directory's own `.claude/settings.json` —
stay the program's as before: a rule is what the allow-always verdict itself writes (recorded:
`Bash(printf hello *)` landed in `.claude/settings.local.json`).

**9.46 The tapes say what they hold.** The fixtures header names each recording and what it
settled; the line Tend wrote in the first tape is marked. Two recordings were added for what
the first did not hold — the approvals tape (allow-always with `updatedPermissions`, the same
compound asked again, a denial the model read as the tool's error, a subagent's approval) and
the AskUserQuestion results the model read (`updatedInput.answers` keyed by the question's
words, the model answering "Bananas") — and the test holds every verdict the adapter encodes
to the exact line the recording sent.

**9.47 Resume is recorded.** `claude -p --resume <id>` keeps the id at `init`, answers from
the earlier turns, and appends to the same `<id>.jsonl`, its first line chained on the leaf
the earlier process left (`CLAUDE_RESUME_TAPE`, `CLAUDE_RESUME_SESSION_TAIL`). The page
states it as recorded fact.

**9.48 The acceptance row names the real file.** Each program row carries its transport, and
the suite waits for the file `transport.transcript.file(stateDir, resume)` names to exist —
`Bun.file(...).exists()` on a file, not `existsSync` on a directory.

**9.49 A settle re-read past the budget is said on the card.** With `liveHistory:
"transcript"`, a `resource-limit` refusal at settle appends one note in Tend's voice to the
transcript (*Tend can no longer re-read this conversation's transcript: … The card shows what
was read last.*), not repeated at the next settle, replaced whole by the next read that
succeeds; everything else stays the log's. **Why not the region's frame:** the frame's kinds
are a closed list keyed per context and condition (`adapter-failing` is the terminal host's
own, and two hosts narrating one kind would clobber each other), and the failure is one
conversation's, so the conversation's own transcript is where it belongs. A new frame kind
is Brian's call.

**9.50 The Permissions menu offers the provider's own modes (amended 2026-09-20).** The menu
lists the modes Claude Code documents — `bypassPermissions`, `dontAsk`, `auto` included — and
the program's reported current mode is the worn value, never hidden. A mode the provider
reports that the documented list does not carry (a settings file's `permissions.defaultMode`,
say) leads the menu under its own name. Tend relays the exact value back; it does not translate
or replace the provider's policy (§4.5). The earlier "never offers a verdict Tend will not
send" rule, and the open question of overriding a `bypassPermissions` settings mode at `init`,
are both dropped: overriding the provider would be exactly the intervention the ownership
  boundary forbids.

**9.10 Program three.** Brian's order is Claude Code, Codex, OpenCode. `opencode acp` (stdio
JSON-RPC) fits the child arm today; `opencode serve` needs the reserved service arm (§6.4).
Take ACP as program three and defer the service arm, or schedule the service arm with
OpenCode?

### Codex (AG-02) — decisions taken, for Brian

**9.49 `encode` reads the fold.** `ChildTransport.encode(request, { commandId, memo?, resume? })`:
the driver hands every adapter the memo as `decode` last left it and the record's `resume` as
`command` was handed it, read-only. **Why:** Codex names its own ids in every request — the thread
in `turn/start`, the turn in `turn/interrupt`, the thread to `thread/resume` at a revive — and a
pure `encode` with only the command id cannot spell them; the alternatives (an adapter that holds
mutable state between `command` and `encode`, or a daemon that reads inside the memo) break the
laws this seam was built on. Additive: pi, Claude Code and the fake ignore both. The purity law
survives literally — `encode` still does no I/O and writes nothing. **Open:** whether `resume`
belongs in the context at all, or the daemon should seed the first memo from it; the former keeps
"the daemon never reads inside the memo" exact.

**9.50 A configure is a proven read carrying its value.** `model`, `effort`,
`serviceTier` and `permissionMode` are `turn/start` parameters in Codex, not thread
state, and `thread/settings/update` is experimental (opted into at `initialize`, which
Tend does not do). So a `configure` is refused against the memo's facts in `encode` (a
model the list lacks, an effort the model does not offer) and, when it passes, written
as a `thread/read` whose id is `<commandId>#configure#<setting>=<value>`; `decode`
records the accepted value in a bounded `configured` map (never in the
provider-reported `facts`), and the next `turn/start` wears it. It takes effect on the
next turn, never inside the running one; the read proves acceptance, not an active-turn
mutation. `serviceTier` is a text setting labelled **Service tier (next turn)**: any
non-empty string is relayed, a blank resets it to the schema's `null`, and Tend
hardcodes no plan or entitlement. **Open:** opt into `experimentalApi` for
`thread/settings/update` once a recording shows what it changes.

**9.51 Tend's refusal notes are kept on the memo and re-printed from `thread/read`.** The host
replaces the rows whole at every settle (§9.42 left `reply` on the interface open), so a note Tend
printed for a request it refused vanished at the settle for any program; Codex's fast settle made
the acceptance suite see it. The adapter keeps its refusals by turn on the memo (bounded at 32)
and prints them again inside the turn on every history re-read. At rest the rollout does not
hold them — the same gap Claude Code's file has. **Open, for the seam:** whether the host should
keep rows it minted itself (a note with no cursor) across a re-read, which would retire this
adapter-side workaround for every program.

**9.52 `cancel` is never a verdict; words decline.** Codex's command approvals offer `cancel`,
which aborts the whole turn — that is the abort verb's to do, so it is dropped from the options
and refused as a choice. `ConversationAnswer.text` on an approval declines (the program's
`decline` carries no words, unlike Claude Code's `deny`); a dismissal declines too.

**9.53 The home is inside the state directory, again. Superseded (2026-09-20).** As first
written this set `CODEX_HOME=<stateDir>/codex`, the same call as §9.4 for Claude Code — for the
same reason (the rollout read at rest from inside the directory Tend owns) and with a larger cost:
Codex's `config.toml` (model provider, MCP servers, sandbox defaults) and `auth.json` private to
the conversation, and no keychain path on any platform. The review-fix step reversed it: Codex
keeps the home the launch environment already names — `CODEX_HOME`, else `$HOME/.codex`; Tend
forces neither — and reads the rollout at rest from that home's `sessions` and
`archived_sessions` subtrees through the common transcript roots. The private
`<stateDir>/codex` home remains only for records written before the common roots.
`OPENAI_API_KEY` in the daemon's environment and `args: ["-c", "key=value"]` remain the documented
ways through.

**9.54 `steer` is the one delivery mode; `fork` is refused.** `turn/steer` speaks into the running
turn and is declared; `thread/queue/add` is experimental and not declared, so a plain prompt
mid-turn is the program's to refuse or queue and mail waits for the settle. `thread/fork` exists
(by `beforeTurnId`) and is not wired: the reserved `fork` takes a user item's cursor, Codex's
branch point is a turn id, and the new thread would become the record's `resume` — the
acceptance suite's fork step assumes the branch stays on the record. A decision for Brian, not a
guess.

**9.55 What only a recording can settle.** The fixtures are written from the protocol's types and
say so; the page lists the facts a recording must confirm — `Thread.path` being filled (the
resting read depends on it), the order of `thread/started` against the `thread/start` answer,
`turn/start` mid-turn, the `availableDecisions` a build offers, `fileChange.changes` when streamed.
Recording the installed binary through this adapter is the first thing AG-02 owes; nothing here
should be taken as verified until it is.

**9.56 Tend states the approval policy, always. Superseded (2026-09-20).** As first
written this made Tend state a default `on-request` and put a reported bypassing policy
back on the launch's. Brian's ownership decision (PR #241) puts permission policy with
the provider: Tend states a policy only when the declaration names one, and a reported
policy — `never` included — stands. See §9.62.

**9.57 The clap-shaped args guard is gone. Superseded (2026-09-20).** The guard learned
clap's attached short values so it could refuse `-anever`, `-capproval_policy=never` and
`-sdanger-full-access`. Provider ownership deletes the refusals with the guard: `args`
now pass through exactly whatever the author wrote. See §9.62.

**9.58 The memo keeps a change's kind and path, never its diff.** `item/started` for a
`fileChange` copied the whole `changes` array onto the memo, and one diff past the driver's
256 KiB memo bound retired the child mid-turn. The approval reads only kind and path, so that is
what the memo keeps (`changeNamesOf`); the item row still prints the diff as the tool's output.

**9.59 The resting read drops a closed list of the program's tags.** `isProgramContext` dropped
any user message that was one XML element, a person's `<div>hello</div>` included. It is now
`environment_context` and `user_instructions` (the tags `codex-rs/core` writes), as Claude Code's
adapter lists its own; a tag a later build adds is on the unrecorded list.

**9.60 An empty palette is asserted as empty.** The acceptance row's `command` is `string | null`;
`null` asserts `agentInfo.commands` equals `[]` rather than passing an empty needle to `toContain`.

**9.61 The adapters share one helper module.** `transport-helpers.ts` carries `speakably`,
`isRecord`, `stringOf`, `numberOf`, `withoutKey`, `tokensOf`, `toolBody` and `selectOf` (the
transcript pager over an adapter's `rowsOf`); the three adapters import them. No program's word
lives there.

**9.62 Provider-owned permissions; explicit choices only (2026-09-20).** Review of the Codex
commit under Brian's decision: the provider and its harness own permissions, and Tend's
enforcement boundary is its own authenticated action/SDK reach, not the program's shell or file
access. Deleted from the adapter: `CODEX_APPROVAL_FLAGS`, `CODEX_APPROVAL_OVERRIDES`,
`codexFlagOf`, `BYPASSING_POLICIES`, the default approval policy, the restrictive
`SANDBOX_MODES` list, and the launcher's `never`/sandbox refusals. `approvalPolicy` and `sandbox`
take any non-empty string and relay exactly; `args` pass exactly. `thread/start`/`thread/resume`
carry an approval policy or sandbox only when the launch names one. `turn/start` carries only
explicit launch options and accepted `configure` selections — a provider-reported policy,
`never` included, is never echoed as an override. The memo keeps provider-reported `facts`
read-only alongside a new bounded `configured` map of accepted explicit values; the description
shows both, offers every known policy including `never`, and leads with an unknown reported
policy under its own name. No claim is made that Tend grants or limits the program's shell or
file access. **Codex guidance default is the neutral capability reference alone:** `codex()`
passes `false` for an omitted `guidance`, and the shared `cliGuidanceOf` (which still serves
Claude Code's default pairing text) is unchanged. Tests pin the same thread identity, configured
model/effort/serviceTier in the next `turn/start`, no mutation of a running turn, omitted
policy/sandbox by default, explicit values preserved, and a reported `never` not rewritten.

### Decisions taken in the OpenCode commit (`claude/agent-opencode`), 2026-09-16

**9.49 OpenCode is driven over `opencode acp`, not `opencode serve` and not `opencode run
--format json`.** ACP is JSON-RPC one object per line on stdio — the ndjson framing the daemon
already owns — so the child arm carries it with no second framing and no service arm. The
service arm (§6.4 b) stays reserved and unshipped. `opencode run --format json` was not taken:
it has no permission round trip (a `--auto`-less run cannot ask, and `--auto` bypasses), and
Brian's decision is that every agent approval is a Tend request. What ACP loses against
`serve`: nothing on the conversation surface Tend uses today; one long-lived process per
conversation rather than one per machine. What it loses against pi: no mid-turn steer (a
message sent mid-turn is queued by the program and runs after the turn, like Claude Code).

**9.50 `encode` is handed the program's last `resume`.** `encode(request, { commandId,
resume? })` — additive and optional. A program whose session the client opens (`session/new`
or `session/load`) cannot name it from argv; Codex's `thread/resume` needs the same. The
driver keeps the value current: the moment a `resume` event is decoded, every later `encode`
sees it, so a program that mints its identity in the handshake carries it on its very next
request. The record's persisted resume is unchanged.

**9.51 `liveHistory: "events"`: a program with neither a read command nor a file.** OpenCode
keeps its sessions in SQLite (`opencode.db`), and spawning to read (`opencode export`) is
what §3 forbids. So: the fold's `item`s are the record; nothing is re-read at a settle;
`transcript` must be absent (checked at definition time); a resting session reads empty until
the next revive, when `session/load` replays the whole history through the same fold (the
design's stated cost in §3, now a shipped case). The replay rides the driver's replay buffer
(1,000 frames) before adoption — a session past that loses its head on the card. **Open for
Brian (9.55).**

**9.52 The daemon puts Tend's own prompt on an `"events"` transcript.** The program echoes
nothing, so the person's words would never appear. For `liveHistory: "events"` only, the host
appends a user item in Tend's reading vocabulary (text, image parts, other attachments named)
under the request's command id as the cursor, *as the prompt is sent* — before anything the
program says of it, however fast the program answers — and takes it off again if the program
refuses the prompt. Every other program speaks the words back itself and is untouched. The
alternative — carrying the words in the JSON-RPC request id so the adapter could speak them
back — was refused as a hack that also lands the words after the answer.

**9.53 Every request is proven by a cheap read.** A `session/prompt` answers only when the
whole turn is over (and, recorded, only when every turn queued behind it is over too), and a
`session/cancel` and a permission's answer are never acknowledged. So each is followed by
`session/list { cwd: "." }` carrying `<commandId>#ack:<verb>`, whose answer — even an error —
proves the line before it was consumed (pi's convention). Recorded: the list answers at once
mid-turn. A turn short enough to end before the program reads the proof is handled: the memo
marks the crossing so the second answer leaves the status where the first put it.

**9.54 The program's mode is Tend's `permissionMode`.** OpenCode's config option `mode`
(build / plan / an agent of the user's own — "executes tools based on configured permissions"
/ "disallows all edit tools") is worn under the reserved id, labelled *Mode*; its `model`
option under `model`; any other config option under its own id; `compact` sends `/compact`
(recorded: a real compaction, the summary spoken as an agent message, folded to a compaction
note); `effort` and `fork` are refused in the program's words (`session/fork` copies a whole
session, never before a message). The permission verdicts are the program's own options —
*Allow once*, *Always allow*, *Reject* — by `optionId`. A permission rule of `allow` in the
user's `opencode.json`, and any launch `args` the user writes, are the user's own, as a
settings rule is for Claude Code; Tend relays them and decides no policy (§9.62).

**9.55 Open: empty at rest.** A resting OpenCode card shows no transcript until revived.
Options: (a) accept, as §3 stated; (b) a Tend-kept item log for `"events"` programs —
`<stateDir>/items.jsonl` in Tend's own vocabulary, appended by the host and read by the
generic resting reader (the daemon then owns a transcript, which D5 avoided); (c) read the
program's `opencode.db` directly (a vendor schema in the daemon; refused by the same law as
the SDK import). Taken here: (a), with the cost printed on the docs page.

**9.56 Open: the program's home is shared.** Unlike Claude Code (§9.4), OpenCode is not
pointed inside the state directory: `OPENCODE_CONFIG_CONTENT` layers the guidance file, the
model and the agent over the user's own configuration, and the program's providers,
credentials, plugins and sessions are the ones in its home — Tend's sessions sit beside
terminal sessions in `opencode session`. This keeps the login (the reverse of Claude Code's
cost) at the price of a shared database. `--pure` is the user's to add.

**9.57 Open: a lost session.** A `session/load` the program refuses (its database no longer
has the id) falls back to `session/new` through `reply`, with a note on the transcript, rather
than a lane that can never revive. The alternative — refuse the revive with the program's
sentence and leave the record as it was — loses nothing but leaves no way forward from the
card.

**9.58 Open: the fixtures' model is fake.** No model provider is reachable from this
environment, so the recordings drive the real 1.18.31 binary against a fake OpenAI-compatible
provider (`@ai-sdk/openai-compatible`, in the binary): every frame is the binary's own — the
permission requests, the tool lifecycle, the file-write request, the load replay, the cancel
— but the model's words are scripted. A recording against a real provider on the daily driver
would confirm the `agent_thought_chunk` shape (never seen: the fake model does not think) and
the question tool, which 1.18.31 does not ship over ACP.

### Decisions taken in the review of the OpenCode commit, 2026-09-16

**9.59 Open: the probe writes.** SDK-03's probe rule says a probe must change nothing, and
`ProbeRequest` keeps the verb read; OpenCode's `describe` is the handshake, and its
`session/new` creates a row in the program's database before the child is trusted. A spawn
refused after the handshake (`wearConfigured` refused, a `seed` throw, the host's unspawn path)
orphans a `New session - <time>` in `opencode session`, and the lost-session fallback (§9.57)
mints another. ACP has no delete, so nothing cleans them up. Alternatives: (a) accept and say
so (taken: the transport header, the docs page's Limitations, this entry); (b) a probe of
`initialize` alone, with the session opened by the first prompt — but a revive's replay must
run before adoption, so `session/load` would still have to be the probe on a revive, and only
the first spawn's write would move; (c) `session/close` on the refusal path — closes, does not
delete. For Brian.

**Updated 2026-09-21.** Brian decided that an inactive provider-owned record
after a failed startup or switch may remain when no supported safe deletion is
available — a later improvement, not a blocker for the current change
([SDK-14](../../backlog/sdk-generality/issues/14-provider-record-cleanup.md)).
The precise current limitation: `session/new` may create the durable row
before the handshake is acknowledged, and the current acceptance permits the
retained inactive record only — a running orphan process or orphan work is
never acceptable, and owned processes are stopped and reaped as usual.
`session/close` stops the program's runtime work but does not prove the row's
deletion, so it is not used as cleanup. The original conversation and history
are preserved.

**9.60 `OPENCODE_CONFIG_CONTENT` merges; it does not replace.** Read from the 1.18.31 source
(`packages/opencode/src/config/config.ts`): the layer is loaded after the global and project
files and merged through `mergeConfigConcatArrays` — remeda's `mergeDeep`, with `instructions`
concatenated and de-duplicated. So the user's `permission` rules — the only source of every
`session/request_permission` — are untouched by the layer, the user's own `instructions` keep
Tend's appended, and `model` and `agent` win only when the layer names them. An organisation
config from an OpenCode account merges after the layer. The layer is built over the
environment's own `OPENCODE_CONFIG_CONTENT` when one is set, so a value the user placed there
is preserved rather than replaced (§9.62). **Open:** a tape recorded on the daily
driver with the home's `permission: { bash: "ask" }` rule and the layer set — the recordings
in the tree were driven through this launch, but the harness that made them is not in the
tree, so the environment they ran with is not pinned.

**9.61 Read only what is recorded.** The `current_mode_update`, `session_info_update` and
`plan` branches are gone: 1.18.31's ACP agent (`acp/event.ts`, `acp/service.ts`,
`acp/usage.ts`) emits exactly `user_message_chunk`, `agent_message_chunk`,
`agent_thought_chunk`, `tool_call`, `tool_call_update`, `usage_update`,
`available_commands_update` and `config_option_update`, and the three removed were read on
the protocol alone. `agent_thought_chunk` stays, named in the header as the one shape read on
the source rather than a tape. And a cancel
answers a standing permission in both orders: the recorded order (the proof read's answer
first) and the fake's (the turn's own answer first) each reply `cancelled` exactly once, from
`endTurn` or the `ack:abort` branch, whichever the memo still finds the ask in; the
acceptance suite aborts a turn while a permission stands.

### Decisions taken in the permissions-ownership reconciliation, 2026-09-21

**9.62 The provider owns its permission policy; Tend carries what the user wrote.** (Brian's
clarification, 2026-09-21: provider/harness permissions are handled by the provider and the
harness underneath, not by Tend; Tend's own boundary is the authenticated session calling a
Tend action.) OpenCode's adapter therefore refuses no launch `args`: every explicit entry
rides `opencode acp` byte-for-byte, and whether it approves every permission is the user's
decision in their own context file. The default guidance is the neutral capability reference
alone; pairing preferences are opt-in through `guidance: { source }`, never shipped by
omission. At launch the adapter reads any `OPENCODE_CONFIG_CONTENT` already in the
environment and keeps every key it holds — permission rules, plugins, provider settings and
unrelated configuration — appending Tend's guidance to `instructions` in order and replacing
only a `model` or `agent` the declaration names; content it cannot preserve whole (invalid
JSON, not an object, instructions that are not strings) is refused visibly rather than
dropped. Tend's own authenticated session/action boundary, protocol validation and lifecycle
guarantees are unchanged.

### 2026-09-23 dispositions (PR #282, the aggregate of #231, #233, #239, #241, #242)

The questions the source PRs left open, answered where a document, a ruling or the code
already answers them. Each is a default Brian can overrule on #282; the rest are carried to
the PR body.

**9.5 `compacting`.** Answered by §9.30: `busy` is a word on the snapshot and the renderer
matches on nothing; `compacting` stays in `CONVERSATION_STATUSES`
(`packages/protocol/src/wire-vocabulary.ts`) for SDK-01 to shorten. SDK-01's four-status list
is right about the destination; this branch does not move it.

**9.8 SDK-02.** Its closed verbs land here in part: chips, the reserved `model` / `effort` /
`compact` settings mapped inside `pi()`, and `fakeAgent()` in `tend/testing`. `respond` takes
the closed `ConversationAnswer` instead of passing program shapes through (§9.34). The SDK-02
ticket carries a 2026-09-23 comment naming which criteria landed and which stay open.

**9.9 The acceptance run's home.** Applied: the suite is `tests/acceptance/conversation.gate.ts`,
which the gate target (`bun run test:gate`, on every pull request in `gate.yml`) runs as one of
its `*.gate.ts` files; it needs no `TEND_ACCEPTANCE` and plain `bun test` does not discover it.
No edit to REL-02's `tooling/test-shards.ts` was needed. It had rotted once while nothing ran it
(#282 step 1.0 repaired it); 12 of 12 pass, in about 60 s.

**C7 surfaces on the conversation card (2026-09-23).** There is no Inbox on main (Brian,
2026-09-23; the feed left in `762f2f00`). A provider's permission request or MCP elicitation
surfaces on the conversation card only, as the session's waiting ask, which desktop and phone
both draw; the gate proves it on the board stream (`conversation.gate.ts`, the `board`
steps).

**9.10 OpenCode over ACP.** Shipped: `opencode()` rides `opencode acp` on the child arm
(§9.49 onward). The service arm (`opencode serve`) stays deferred; nothing needs it.

**9.12 The `stateDir` rename at first revive.** Rename at revive, as recommended and as
built ("an older record is read from its file at rest, and moves into a state directory at
its first revive", `conversation-host.test.ts`). There is no downgrade path to protect: a
build is matched to its daemon and SDK exactly and makes no compatibility promise
(`packages/tend/README.md`, *Stability*; `packages/tend/package.json`).

**9.24 `sessions.agentInfo`.** Stays, for authored contexts only (§9.24); retiring it is
SDK-02's or a later ticket's call.

**9.27 The `configured` record.** Not migrated (§9.27): it is mapped onto the reserved
settings at every revive. A program switch does not carry one program's settings to another
(C1), so the old shape never crosses programs.

**#233 Q2, the terminal re-check.** There is no terminal dropdown: a context names its
terminal in source. The terminal check runs at every activation (boot and a changed source),
and a spawn asks the presence half itself, refusing that one session when a shipped terminal
is missing (C2). Agent programs are re-checked only while the Provider menu is open (A7).

**#233 Q3, `attach().argv[0]` versus a declared executable.** Kept: the SDK gains no field. A
terminal named by path, or one Tend does not ship, reports for itself when it spawns.

**#233 Q4, pi's install wording.** Moot: each program carries its own `install` sentence
(`AgentProgram.install`), pi's included, and the dead pi-only table is gone.

**#239 Q2, `bare` defaults to false.** Kept: bare mode reads no keychain and no OAuth token,
so a default of `true` would drop the person's own login, against A2 (run on the person's own
home and login).

**#239 Q6, `request_user_dialog`.** Never sent: Claude Code sends it only to a host that
declared `supportedDialogKinds` at `initialize`, and Tend declares none
(`claude-code-transport.ts`). Nothing to serve.

**#241 Q1, `resume` in `encode`'s context.** Resolved by `7b5bbb9e`: the launch `resume` stays
immutable, and the program's current identity comes from the memo.

**#241 Q2, rows the host minted across a settle re-read.** The host keeps none. The adapter
keeps its own refusal notes on its memo, by turn, and prints them again from every
`thread/read`, so the settle re-read does not drop Tend's line while the child stands
(`docs/agents/codex.md`, *What Tend does not serve*).

**#241 Q5, `item/permissions/requestApproval` auto-refused.** No longer: it is a permission
card (allow for this turn, allow for this session, deny), and MCP elicitations from Codex and
Claude Code are cards too (C7; #282 commit `4bd5d3f4`). Tend refuses only `item/tool/call`,
the auth-token refresh and methods added later.

**#241 Q7, the guidance module's name.** `claude-code-guidance.ts` is now `cli-guidance.ts`,
named for the three programs it serves (#282 commit `556feb68`).

**#242 Q6.** Moot, as recorded on #242.

**Still open, carried to the #282 body:** 9.35 (a resting conversation's text setting) and
9.39 (the print line's split) have no document that answers them.
