# SDK-02 — Conversation verbs opaque to the program

ID: SDK-02
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [SDK generality](../spec.md)

## Problem

Five conversation entries carry pi's vocabulary on the public surface:
`sessions.fork` takes pi's `entryId` and returns `forkMessages`;
`ConversationResponse` is "exactly one of the three shapes, mirroring pi's
dialog protocol"; `configure` is a closed union of model, thinkingLevel and
compact; `agentInfo` returns pi's palette; `ConversationGlance` and the
transcript carry `thinkingLevel`, `contextPercent`, `held`, `statusLines`,
`model`, `stats`. `ConversationPromptInput.mode` documents what pi refuses.
Every one of these is a place a different program cannot fit.

## Outcome

Tend's conversation verbs name what a person does — speak, answer, adjust,
branch — and carry the program's own words opaquely. The program (SDK-03)
declares what settings, dialog answers and branch points mean.

## Interface (product requirement)

```ts
// packages/tend/src/index.ts

export type ConversationPromptInput = {
  id: string
  message: string
  attachments?: UploadedFile[]
  /** A delivery mode the program declared (SDK-03 `modes`); absent = the
   *  program's default. Unknown modes are refused with the program's words. */
  mode?: string
}

/** Answer a pending request. `response` is whatever the request asked for;
 *  Tend relays it and never interprets it. */
export type ConversationRespondInput = {
  id: string
  requestId: string
  response: unknown
}

/** One setting per call (D2 stands). The program validates name and value. */
export type ConversationConfigureInput = {
  id: string
  setting: string
  value: unknown
}

/** Branch: a new conversation from a point in this one's history. Replaces
 *  `sessions.fork`. `cursor` is a transcript page cursor Tend handed out. */
export type ConversationSpawnDetails = {
  prompt?: string
  cwd?: string
  env?: Record<string, string>
  /** Settings worn before the first prompt and re-worn at every revive. */
  settings?: Record<string, unknown>
  from?: { session: string; cursor: string }
}

export type ConversationTranscriptAnswer = {
  epoch: number
  revision: number
  draft: string
  status: ConversationStatus
  items: unknown[]
  pendingRequests: unknown[]
  page?: ConversationPage
  /** What the program says about itself right now — its settings, palette,
   *  usage — as the program shaped it. Replaces `agentInfo`, `statusLines`,
   *  `model`, `thinkingLevel`, `stats`, `held`. */
  program: unknown
}

export type ConversationGlance = {
  program: string
  status: ConversationStatus
  revision: number
  epoch: number
  pendingRequests: number
  statusLine?: string
  /** Up to four short chips the program chose to show (SDK-03 `glance`):
   *  a model name, a context percentage, whatever it has. Tend prints, never reads. */
  chips?: readonly { label: string; value: string }[]
}
```

Removed from the catalogue: `sessions.fork`, `sessions.agentInfo`. Removed
types: `ConversationForkInput/Answer/Message`, `ConversationResponse`,
`ConversationControlChange`, `ConversationAgentInfoAnswer`. The renderer's
composer foot, model dropdown, effort pill and dialog cards read `program`
and `chips` through the program's presentation (CFG-01/CFG-02), not through
typed fields.

## Acceptance criteria

- [ ] Types and catalogue as above; wire decoders and
  `CONVERSATION_SUMMARY_*_KEYS` updated; a migration maps persisted
  `model`/`thinkingLevel`/`contextPercent` into `chips`.
- [ ] `pi()` (SDK-03) maps `configure({setting:"model"})`, `"thinkingLevel"`
  and `"compact"` to its commands; `respond` passes `{value}`,
  `{confirmed}`, `{cancelled:true}` through untouched; `from.cursor` maps to
  pi's fork by entry id inside the adapter.
- [ ] The default UI behaves identically for pi users: same controls, same
  fork gesture, same dialogs; evidence from the visual harness.
- [ ] `tend/testing` conversation kit exposes `program` and `chips` fakes.
- [ ] `docs/rebuild-plan.md` §5 and the chat-surface decisions record the
  replacement of D2's closed vocabulary by "one setting per call".

## Open questions / prerequisites

Depends on SDK-03 for the program-side declarations. `draft` stays a verb
(D13).

## Comments

2026-09-09 — Opened from the SDK generality audit.

2026-09-23 — Design §9.8 (does SDK-02 land in SDK-03's branch or before it?) is answered by
PR #282: the parts SDK-03 needed land there, and this ticket keeps the rest. Landed in #282:
chips (`ConversationChip { id?, label, value }`, the model and effort as reserved settings,
not chips); `pi()` mapping `configure` of the reserved `model`, `effort` and `compact`
settings to its commands inside the adapter; `fakeAgent()` in `tend/testing` speaking chips.
Different from this ticket's text: `respond` takes the closed `ConversationAnswer` (`choice`,
`choices`, `text`, `answers`, `cancelled`) rather than passing `{value}` / `{confirmed}`
through, because the renderer must not know a program's answer shape (design §9.34); the
persisted `configured` record is mapped at every revive rather than migrated (§9.27). Still
open here: the migration of persisted `model` / `thinkingLevel` / `contextPercent` into
chips, the visual-harness evidence, and the §5 / chat-surface decisions text.

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#21 (P1)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — Cross-package protocol/daemon type surgery with a required migration for persisted model/thinkingLevel/contextPercent fields and parity evidence against the existing pi UI — real ambiguity in getting the migration right without regressing pi users.

Definition gaps:

- Depends on SDK-03's program-side declarations for `modes`, `chips`, `program` shape — confirmed still unimplemented (grep finds `agentInfo`/`ConversationResponse` still live in packages/protocol/src/client.ts:640,902,29 and no `ConversationSpawnDetails`/opaque `program` field in packages/tend/src/index.ts).

Still waits on: SDK-03.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
