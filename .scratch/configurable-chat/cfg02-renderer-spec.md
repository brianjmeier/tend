# CFG-02: selected tool and request rendering

Status: A and B1 approved by coordinator; A implemented on PR #180 base
`27c8a4d4c50b386360bb46dc66e1e6ade059a5ab`. B1 follows in a separate PR;
B2 remains gated. This document records the planning contract; implementation
and verification amendments are in `tool-renderers-receipt.md`.

## Decision proposed

Extend the existing authored conversation presentation with selected tool/result
and request **bodies**, keeping transcript identity, bounded original-content
access, pending request custody and submission in their existing owners. An
ordinary authored module decides which convention it understands; Tend core never
looks for an action name, workflow key, `/ask/i`, or Pi edit payload to choose it.
Unknown and incomplete data keeps a usable generic rendering.

Deliver the tool/result seam first. It is supported by actual tool-call identity
and opaque result facts today. Request presentation and the unsafe freeform
handoff correction are separate reviewable slices. Reliable automatic multi-step
correlation is not available in the observed Pi transport and is not a prerequisite
to specify or implement the independent tool renderer.

## Current facts and leaks

| Fact | Current source | Consequence |
| --- | --- | --- |
| Assistant tool calls have `id`, `name`, `arguments`; tool results have `toolCallId`, `toolName`, content, details and isError | `packages/renderer/src/chat/chat-protocol.ts:15`, `:33`; `chat-session.ts:292` | Join by actual toolCallId. Preserve unmatched results; never invent a matching call. |
| The current model exposes args, partial text, final text, details, done/error and original-content reference | `packages/renderer/src/chat/chat-session.ts:45` | A renderer seam needs mostly public types and data plumbing, not a new stream. Raw result content and completeness need explicit preservation where the current model flattens them. |
| Orphan results become generic receipts and lose their structured model fields | `packages/renderer/src/chat/chat-session.ts:303` | Keep the readable fallback. A selected result body must also work when the call is off-page, or explicitly fall back without synthesizing it. |
| Generic transcript code uses substrings to infer read/edit/bash/web/skill and reads Pi edit argument/detail shapes | `packages/renderer/src/sessions/Transcript.tsx:23–100`, `:215` | Those conventions belong to an explicitly selected authored adapter. A tool named `credit_reader` must not become a file-read operation because its name contains read/edit. |
| Oversized message previews drop details and can trim arguments; full originals remain behind content references | `apps/daemon/src/conversations/conversation-pages.ts:139`, `:167`; `Transcript.tsx:132` | Absence in a preview is not evidence of absence in the original. No successful typed interpretation from truncated JSON. |
| Tend actions return their actual JSON as Pi text content and opaque details | `apps/daemon/src/agents/pi-extension.ts:546–587` | DK-03 can render a real action result without injecting a transcript message. No widget or draw-to-transcript bridge is needed. |
| Widgets are current-epoch standing snapshots with placement and opaque keys | PR #180; `conversation-state.ts:166`, `ConversationWidgets.tsx` | A widget is not tool history and is never evidence that a particular tool succeeded. |
| Pending UI requests are id + method + payload | `packages/renderer/src/chat/chat-protocol.ts:80`; pinned Pi `rpc-types.ts:248–293` | No tool origin, extension identity, parent request or interaction chain is present. |
| Daemon currently chooses latest `/ask/i` tool or sole running tool, replaces the pending array with a singleton, and uses tool-end to remove dialogs | `apps/daemon/src/conversations/conversation-state.ts:127–138`, `:285–333` | These are inferences, not protocol-backed correlation/lifetime. Copying them into an integration would not solve CFG-02. |
| Composer holds freeform words, submits the sentinel, then automatically responds to the next input after the old request disappears | `packages/renderer/src/sessions/SessionSurface.tsx:451–494` | The unrelated next input can receive the words. The comment promises a relationship the wire does not prove. |
| Controller clears a response only for its captured epoch; daemon validates current pending ID and writes a fire-and-forget Pi response | `chat-session.ts:1466–1488`; `conversation-host.ts:1741–1767` | Keep those owners. A Tend acknowledgement is not proof Pi consumed the answer. |

The Pi evidence is the previously verified official v0.85.1 checkout at
`/private/tmp/tend-pi-navigation-0851`, upstream base
`d981de1229ef899957bbe968bc8dcda02a21f477`. Its unrelated local navigation patch
is not adopted here. `createDialogPromise` in `rpc-mode.ts:98–130` keeps requests
in a map, creates a UUID and emits id/method payload. Timeout and signal abort
remove an entry locally without emitting a correlated terminal event. The input
and select wrappers at lines138–150 forward no origin or chain metadata. The
pi-ask-user package itself still needs an exact source/version receipt before
claiming compatibility with any selected adapter beyond Tend's present behavior.

## Public tool/result contract — slice A

Proposed names, not existing exports:

```ts
type ConversationToolFacts = {
  readonly sessionId: string
  readonly epoch: number | null
  readonly entryKey: string
  readonly toolCallId: string | null
  readonly toolName: string | null
  readonly call: null | {
    readonly arguments: unknown
    readonly completeness: "complete" | "preview"
  }
  readonly result: null | {
    readonly content: unknown
    readonly details: unknown
    readonly isError: boolean | null
    readonly completeness: "complete" | "preview"
  }
  readonly partialText: string | null
  readonly phase: "running" | "completed" | "unknown"
}
type ConversationToolBodyProps = {
  readonly tool: ConversationToolFacts
  readonly fallback: React.ReactNode
}
// Added alongside Footer/Activity/InitialLoading/Widget:
// ToolBody?: React.ComponentType<ConversationToolBodyProps> | null
```

Use real observed identity and preserve raw bounded values. Null is unknown or
not observed, never an invented success. An orphan result can have a toolCallId
and no call; a running call has no completed result. Receiving a result with
isError=true must keep the host's failed label even if the body renderer fails.
Fields whose current reducer drops information are a deliberate small projection
change with tests, not a claim these fields already exist intact.

`ToolBody` is selected using the existing owning view's `conversation` export and
per-opening override precedence from #180. It receives no client, subscription,
request responder, or transcript mutation API. Authored code can decode a schema
and return a component, or return `fallback`. Shared modules compose ordinary
React; there is no resolver catalogue or name-matching registry in Tend core.

The host continues to own the stable history row, actual tool name/identity,
observed running/error state, folding and original-content access. Null hides
only the custom body, leaving the generic host row and original access intact.
No match/unsupported schema should return the supplied generic body. An authored
exception or lazy load gets the local fallback plus a speakable status, as in
#180. Host chrome offers a way to show original data even when a custom body
renders successfully; styling cannot silently turn a refusal into success.

The generic body prints literal tool name, bounded readable args and output,
and offers the existing segmented original-content reader. It does not interpret
filenames, actions, edit pairs, skills, recommended options or workflow semantics.
A complete original may be opened on demand; it is not automatically downloaded
to make the custom renderer match. No second cache, endpoint or read concurrency
pool. Multiple/off-page results remain visible and fold only on actual identity.

Existing Pi read/edit/skill presentation is moved as droppable source to an
explicitly selected adapter, not left as a hidden fallback in the generic row.
The authored selection must be visible in the example view's source. Exact
adapter ownership/default selection needs coordinator approval before migration;
absence of an integration gets the honest generic view, not silent heuristics.
Use the existing supplied kit trace/diff parts, promoting only missing presentational
helpers; do not create a parallel chat implementation.

## Request renderer and safe text correction — slices B1/B2

The same body selection mechanism can expose `RequestBody` later. Its public
facts are the observed request `{ sessionId, epoch, id, method, payload }`, with
opaque payload and an explicit completeness indicator. The host owns the request
row and bound response actions. The body does not receive `respond(anyId, ...)`.

The bound action surface is discriminated by recognized Pi protocol method:

- select: supplied string options and `choose(value)`; ordinary fallback preserves
  complete labels and exact values, including any literal freeform sentinel.
- confirm: `confirm(boolean)`.
- input/editor: `submit(string)`.
- unknown/unsupported method: readable raw facts and original-content access;
  no guessed response schema or invented affirmative/cancel semantics.

Cancellation is offered only when the actual supported request protocol admits
`{ cancelled: true }`. Widget/status/notify events never gain response actions.
The host verifies the captured session, epoch and request ID are still current,
serializes a response attempt, exposes pending/error state, and invokes the one
existing controller response path. A stale closure refuses without sending; a
local UI acknowledgement says the response was sent to Pi, not that an extension
has necessarily consumed it. No new authority is granted.

Selected request styling may decode an explicitly chosen extension convention,
but it may not infer extension origin from a title, tool-name substring, current
running tool count, or temporal adjacency. Formatting an opaque label is not
proof of a relationship between dialogs. Migration of optional recommendation
and title/body conventions belongs to the adapter, not generic option handling.

**B1: separate narrow correction for held freeform words.** Remove automatic
submission of held words to an input merely because a prior select disappeared.
Keep the user's full text in the existing draft. Choosing the extension's literal
custom-response option is an explicit action; when Pi presents a new input, the
user reviews its title and explicitly submits the retained text to that exact
request. Do not overwrite a newer draft, include attachments in a dialog answer,
clear words on view replacement, or submit on mount/reconnect. This intentionally
changes the unsafe one-gesture behavior into two explicit steps until a reliable
transport contract exists. There is no invented chain identifier.

Ordinary input/editor submission still uses the composer and its existing draft
owner. If several observed requests can stand, the target must be explicitly
selected; `find(first input)` is not a safe implicit routing rule. Generic controls
must make the currently targeted request evident. A failed submission preserves
reviewable text with its original identity; a later request never inherits a
queued response automatically.

**B2: request lifetime/correlation is separately gated.** Current singleton
replacement and tool-end/name inference cannot be described as authoritative.
Inventory and tests must distinguish observed request IDs from Pi's true pending
map, and define a safe per-ID presentation without inferring an origin. No new
automatic supersession, chain matching, completion, timeout or cancellation rule
is authorized by the rendering contract. Supported process/epoch retirement and
explicit response/cancel remain host-owned. A native protocol that exposes origin
and terminal events, or a verified extension contract providing equivalent real
facts, is required before reliable automatic multi-step behavior can return.

B1 can be reviewed independently as the immediate misdelivery correction. B2 must
settle current singleton replacement and unknown liveness before claiming the
whole request portion of CFG-02 complete. No Pi upstream publication or merge
release is necessary to review A/B1; neither silently implements a Pi bridge.

## DK-03 authored result seam

Current `filesReveal` calls `pairing(...).reveal` in the authored Workers context
(`examples/contexts/brian/contexts/workers/context.ts:860`). The backend validates
an agent caller, resolves the workspace root, reads/validates the range, publishes
the cue, and returns only `{sessionId, at}` (`lib/desk-backend.ts:266–299`). Its own
description says **opens nothing**. Therefore a trace must say “Pointed to” or
“Cued”, not “Opened”, unless another action's actual result proves an open.

An authored adapter may decode this successful Tend tool result and show the
file/range at its existing tool-result position. It must not watch draw changes,
append fabricated agent/human messages, invoke the action again during render, or
use setWidget to impersonate a historical result. Error, running, incomplete and
unknown-schema cases stay truthful generic traces. Tool-call args are an attempted
target, not proof the cue succeeded.

Recommended authored result evolution, to be settled with Attention:

```ts
// Owned and decoded by the context; Tend carries it as opaque JSON.
type FileCueReceipt = {
  kind: "file-cue"
  version: 1
  sessionId: string
  at: string
  target: { machine: string; root: string; path: string; range?: DeskRange }
  revision?: string
}
```

Names are illustrative pending Attention's contract. Return the canonical root
actually selected by the action and validated range, so replay never resolves an
old path against today's implicit root. Keep existing sessionId/at fields if
expanding the current result. Do not claim this marker is a trusted core semantic.
Only the selected authored decoder understands it. Unknown versions fall back.

A click uses the context's existing file-open/reveal behavior and its dirty-buffer
refusal path. No automatic focus/open on receipt arrival. The renderer must say
when a historical file/range is no longer available. A successful historical cue
is still historical even after the file moves or changes.

**Navigation contract still needs exact review:** the file opener currently lives
in worker-desk local state (`lib/worker-desk.tsx:637`, `:703`). A per-opening
ToolBody may close over that existing callback directly. This proves same-desk
DK-03 without inventing a generic file API. Built-in/detached/foreign-desk openings
cannot pretend they have that callback: their fallback remains readable, with no
dead return link. For “return from every opening”, Attention must specify a
renderer-local authored navigation bridge through the existing public stage/view
runtime, including owner-context identity and dirty-draft refusal. Do not guess
that `useRuntime()` in a foreign desk is the session owner's runtime. No core
`filesReveal`/Workers/action-key branch or arbitrary new navigation payload is
included in slice A.

Attention was asked for exact result schema, navigation contract and reserved
paths. No reply was available when this proposal was drafted; this is an explicit
coordination dependency, not permission to transfer its unpublished WC-04b work.

## Exact proposed path reservations

No paths below are changed by this specification. Review slices independently.

**A — selected tool/result body and generic fallback:**

- `packages/kit/src/conversation.tsx`, `conversation.test.tsx`, `index.ts`;
  new `packages/kit/src/conversation-tools.tsx` and its test, only if promoted
  generic presentational helpers do not fit the existing file.
- `packages/protocol/src/context-view-surface.ts` for actual public value exports.
- `packages/renderer/src/contexts/RegionView.tsx` and its test for export checking;
  existing `tend-view-runtime.test.ts` for catalogue and authored bundle pins.
- `packages/renderer/src/chat/chat-session.ts`, its test and `chat-protocol.ts`
  for bounded raw result/completeness projection and orphan identity.
- `packages/renderer/src/sessions/Transcript.tsx`, its test, `SessionSurface.tsx`
  and its test; preserve the published annotation seam. Coordinate exact live
  shared-file custody again before editing; this is not WC-04b authorization.
- `apps/daemon/src/contexts/install-context-types.test.ts` for installed public
  types and real bundling. Daemon pager production changes are not assumed; if
  completeness needs wire changes, stop with exact evidence/path request.
- New `examples/contexts/brian/lib/conversation-pi.tsx` and its test as proposed
  droppable selected Pi convention adapter; view selection location remains for
  coordinator/Attention approval. No installed config edits.
- `tooling/visual/src/configurable-chat-fixture.tsx` for generic/selected tool cases.

**B1 — explicit freeform handoff correction:**

- `packages/renderer/src/sessions/SessionSurface.tsx`, `SessionSurface.test.tsx`,
  `option-cards.ts`, `option-cards.test.ts`.
- `packages/renderer/src/chat/chat-session.ts/test` only for exact per-ID/epoch
  response admission if existing controller behavior is insufficient.
- Fixture scenarios in the existing configurable-chat visual fixture.

**B2 — selected request bodies and custody contract, after separate review:**

- Kit conversation types/defaults and existing public catalogue/type/runtime tests.
- Renderer SessionSurface/Transcript/option-cards/chat-session and their tests.
- `apps/daemon/src/conversations/conversation-state.ts/test` and
  `conversation-host.ts/test` only after exact per-ID lifetime rules are agreed.
- No Pi file, new transport field, protocol verb or runtime owner reserved yet.

**DK-03 authored proof, Attention-owned and separately reviewed:**
`examples/contexts/brian/lib/desk-backend.ts/test`, `worker-desk.tsx/test`, the
selected authored renderer and Workers view export. Receipt/navigation types may
require `lib/desk-types.ts`; no implied grant. Exact paths and callback contract
await Attention/coordinator review.

## Behavior-first acceptance matrix

1. Actual tool call + result correlates once by ID, including duplicate snapshots,
   partial updates, history prepend, orphan result then arriving call, and epoch
   reset. Unknown/misleading tool names remain literal generic traces.
2. Selected known adapter renders a completed valid schema; malformed, unknown
   version, error, deferred details/args and absent call use truthful fallback.
   Original args/results remain reachable and bounded, including very large data.
3. Second authored convention: DK-03 cue receipt through configuration only.
   Clicking goes through the real opener/dirty-draft refusal; arrival never opens.
   A command refusal cannot paint a success cue. No draw/widget creates history.
4. Replacing/reloading the renderer during streaming/reconnect preserves the same
   controller, editor, pending identities, text, attachments and response attempt.
   A thrown/lazy renderer falls back locally; no new subscriptions or responses.
5. B1 red test: select S disappears; unrelated input U arrives; held words are not
   sent to U. Repeat with late S failure, out-of-order requests, process epoch,
   reconnect, newer draft, multiple simultaneous candidates and unmount/remount.
   Only explicit submission names the chosen current ID; preserve full text.
6. Request generic fallback uses supported method semantics only. Sentinel labels
   are ordinary options unless a selected adapter formats them. Unknown method
   remains readable without an invented response shape. Cancellation/settlement
   tests must distinguish Tend's acknowledgement from unavailable Pi consumption.
7. Typecheck installed `tend/kit`; compile and load actual authored view bundles;
   bidirectional catalogue checks, architecture/runtime checks, focused tests,
   desktop/mobile builds and actual phone/tablet/desktop browser proof. Record
   native/device/live-Pi limitations separately, with no full-suite-green claim.

## Review decisions requested from coordinator

Approve or revise A's public body shape and exact paths; choose ownership and
explicit default selection for the droppable Pi adapter. Approve B1 as the
separate intentional removal of unsafe next-input auto-answer. Keep B2's lifetime
contract separate until observed IDs can be distinguished from inferred liveness.
Resolve DK-03 receipt/navigation contract with Attention, especially non-desk
openings. No product implementation, dependency, new PR or publication is made by
this document. Dependencies proposed: none added.
