# Context-controlled UI — intake on arrival (F5) + context-authored region actions (F7)

2026-07-25. Companion to `board-api.md` (§0 is binding here too) and
`board-briefs.md`. Findings F5 and F7 from the 2026-07-25 local test round.

**Status: both slices are implemented.** Slice 2 (P3, ships F5) landed
2026-07-26; captures in `ui-audit-2026-07-26-arrival-intake/`. Corrections
slice 2 forced on this document:

- §7's "no new Rust/uds surface" was **right this time**: `validate_request`
  already accepts a non-empty bounded body on `POST /v1/sessions/transfer`, so
  the answers ride the wire a move already used. No `uds.rs` change.
- The transfer gained a `SessionOperationError` code of its own,
  `session-arrival-refused`, rather than reusing `session-preparation-failed`.
  Nothing was prepared when a context refuses an arrival, and the retry copy
  should not claim otherwise.
- **An intake that decodes badly is a protocol violation, not a degraded
  intake.** §2 step 2's "fails to decode → transfer fires immediately" is
  implemented where it can be honest: at `setIntake`, which refuses an invalid
  or oversized list whole, leaving the context with no intake and a drop onto
  it unchanged. The canvas-stream decoder stays as strict as every other field,
  because the daemon compiled and capped the document before it reached the
  wire. An intake whose document holds no authored component also asks nothing
  and moves straight through.
- `ArtifactRenderer` gained `onDataChange`, because the intake's commit
  affordance is Tend's own Move rather than a `button` in the author's
  document — the renderer has to report what it holds instead of only sending
  it on dispatch.

Corrections slice 1 forced on this document:

- §7's "no new Rust/uds surface" was wrong for P1. The uds allowlist accepted a
  context action **only with an empty body** (`uds.rs` `validate_request`), so
  it now accepts a bounded body on that path — still paths + size, no schema.
- Presentation actions gained an optional `label` (§2's sketch already writes
  `actions: [{id, run}]`). Tend's auto-rendered fallback skips an action with
  no label: it is named by a button in the author's own document.
- **`ask` carries bound inputs on the session-artifact rail too**, not only on
  the context rail §2 describes. Reviewed and kept deliberately: `button`
  already did this on both rails, so gating `ask` to one of them would be the
  inconsistency, and the payload is bounded identically either way. An agent
  whose artifact pairs an `ask` with a `text-input` now receives the typed
  answer instead of `{}`. Locked down by test rather than left implicit.

Known and accepted: an action declared with neither a `label` nor a button in
the author's document renders nowhere. Validation was deliberately not added —
label-less actions are also how board buttons reference handlers, so requiring a
presentation component to name them would be wrong. It degrades silently; a
dev-mode warning is the right fix if it ever bites.

The wire additions, for the record: `CanvasContextPresentation.document` (the
compiled surface, inline, ≤24 authored components / 8 KB), `CanvasContext.intake`
(`{revision, document}`, inline, ≤16 authored components / 4 KB), an optional
`{data}` body on `POST /v1/contexts/:id/actions/:actionId`, and an optional
`data` field on `POST /v1/sessions/transfer` — both bounded exactly like
artifact interaction data. `examples/contexts/workers` is the slice 1 dogfood;
`reviewers` and `pr-babysitters` are slice 2's.

## 0. The laws this design is checked against

1. **Domain-free vocabulary** (board-api §0). No `pr` / `branch` / `stack` /
   `ticket` / `review` concept enters Tend's types, ever. Refs point at Tend
   entities by id. Workflows live in example contexts. Brian: "we want to find
   the general features that enable the user and agents to build these
   workflows."
2. **Layout/UI is composition and user-driven, never a Tend-imposed template**
   (the `area: left|right|full` rejection). If it's author config it's fine;
   if it's a static Tend template it's not.
3. Corollary the codebase already lives by: contexts never ship arbitrary
   HTML/CSS. Authors write **semantics in a closed component vocabulary**;
   Tend renders them in its own voice (two-voices rule). Expressivity comes
   from composition, not from opening the renderer.

Both findings are the same finding: **contexts need to control more of their
own UI, and the substrate for that already exists** — the board component
vocabulary, its compiler, `ArtifactRenderer`, and the context-action rails.
This proposal adds no second substrate. It adds three small, general
primitives to the one we have.

## 1. What exists today (audit, so the deltas below are honest)

- `setPresentation({status, text, actions})` — status margin note + ≤8
  `{id, label, run}` actions. **Tend renders every action as the same generic
  outlined `compact-action` button in a fixed spot** on the region
  (`App.tsx` `ContextRegion`, `.context-presentation__actions`). This is the
  "Start worker looks awkward" complaint: the context names the action; Tend
  imposes the presentation. `text` blocks are deliberately not rendered on
  the canvas at all.
- `invokeContextAction(contextId, actionId)` — UI → daemon → the action's
  trusted `run()`. **Carries no payload**; the handler takes no input
  (`daemon-host.ts` never reads a body on that route).
- Context boards — `toolkit.setBoard(components)`, summary
  `{revision, attention}` on the snapshot, document via
  `GET /v1/contexts/:id/board`, rendered by `ArtifactRenderer`, actions
  dispatched through `dispatchAction → invokeContextAction`. Same payload
  gap: `dispatchAction(actionId)` drops data.
- The vocabulary **already has free-input components**: `text-input`,
  `select`, `checkbox` carry a `binding`, and `ArtifactRenderer`'s
  `interactionData()` collects every bound value document-wide when a
  `button` fires. On the *session-artifact* interaction path that data
  reaches the agent (`{artifactId, revision, componentId, actionId, data}`).
  `ask` exists but dispatches its ≤4 action buttons with **empty** data — so
  the brief's suspicion is right: an ask-with-free-text does not exist today,
  but only because the last foot of plumbing is missing, not because the
  vocabulary lacks input components.
- Session moves: UI drag → `POST /v1/sessions/transfer {sessionId,
  toContextId}` → registry contextId swap. After F6 (Move CTA deleted),
  drag-and-drop is the only user move path. **The receiving context is never
  told a session arrived.** There is no arrival hook; `onSessionCreate` /
  `onSessionCleanup` are the only lifecycle handlers. The runtime wraps all
  transfers (UI route and agent bridge both land on the runtime's
  `sessionApi.transfer`) — a single choke point.
- Context commands — `defineContextCommand({id, description, input: Schema,
  output: Schema, run})`, agent-facing (`/v1/agent/contexts/:id/commands/:x`,
  capability-authed, caller is a session). Typed input already exists in the
  product — for agents only.

## 2. The primitives

Three additions. Each is domain-free, each is author-composed, and each is a
completion of an existing rail rather than a new system.

### P1 — Context actions carry data

The one missing foot of plumbing, and the foundation for everything else.

- Wire: `POST /v1/contexts/:id/actions/:actionId` accepts an optional JSON
  body `{data?: Record<string, JsonValue>}`, bounded exactly like artifact
  interaction data (same JSON-safety + byte-cap discipline as
  `context-command.ts` uses). Client: `invokeContextAction(contextId,
  actionId, data?)`.
- Daemon: presentation action handlers become
  `run: (data?: Readonly<Record<string, JsonValue>>) => Effect<void, unknown>`.
  Backward compatible — every existing handler ignores the new argument.
  Handlers are trusted code and validate their own input (with `Schema` if
  they want; the workers/reviewers examples already know how).
- Renderer: `dispatchAction` becomes `(actionId, data) => Promise<void>`, and
  `ask` + `button` pass `interactionData()` instead of `{}` when dispatching
  on the context rail.

Consequence, for free: **`ask` + `text-input` on a context board is now a
question with a typed answer.** No new component. Two unrelated workflows can
both want this and neither appears in its name — passes the §0 test.

### P2 — Presentation components: the region's inline surface is authored in the board vocabulary

`setPresentation` grows one field:

```ts
setPresentation({
  status?: {text, tone},                    // unchanged — the margin note
  components?: readonly BoardInputComponent[],  // NEW — the inline surface
  actions?: [{id, run}],                    // handler registry (label now
                                            // lives in the components)
})
```

- The component list is compiled daemon-side through the **same compiler**
  `setBoard` uses, validated by the same artifact-document schema, and the
  compiled document rides the snapshot inline on
  `CanvasContextPresentation` (it already carries a revision; equality by
  revision). Cap it small — this is a glance strip, not a board:
  ≤24 components / ≤8 KB compiled. Oversized → same rejection path as an
  invalid presentation.
- UI: `ContextRegion` renders the document with `ArtifactRenderer` inside a
  `context-presentation` wrapper (scale-tuned CSS, same classes otherwise),
  wiring `dispatchAction=(actionId, data) => invokeContextAction(context.id,
  actionId, data)` — pending/"Sending…"/error states come free from the
  renderer, replacing the bespoke `contextActionMutations` chrome for
  component-declared buttons. `resolveSessionRef`/`onOpenSession` are wired
  too: a context may pin a live `session-ref` on its own region strip. When
  `components` is absent, **today's generic button rendering stays,
  unchanged** — the legacy path is the fallback, not a second system.
- Full vocabulary allowed, including `ask` — but an inline `ask` does **not**
  drive the attention model (it is already visible; attention chips exist for
  surfaces that are closed). Attention stays a board concern.

**Why not "the region simply carries the context board"?** Argued, per the
brief. Same substrate, wrong mount point. The board is deliberately *behind a
chip* with an attention model, because boards are allowed to be large
(64-item plans, pinned logs) and the canvas is a promised calm glance. Inline
the board and either (a) the canvas drowns — breaking the landing's core
promise — or (b) Tend starts deciding *which part* of the board shows inline,
which is a Tend-imposed template (law 2). Instead: **one vocabulary, one
renderer, one action rail, several author-controlled mount points** — board
behind the chip, presentation components on the region, intake at the door
(P3). The author decides what goes where; Tend never excerpts.

This retires nothing structurally: `status` stays (it's the machine-print
margin note, a Tend fixture), `actions` stays as the handler registry, the
unrendered `text` blocks are deprecated in place (already dead on the
canvas).

### P3 — Session arrival: a hook and an intake

Two parts, separable but designed together.

**The hook.** A fourth lifecycle handler on `ContextDefinition`, named to
match its siblings:

```ts
onSessionArrive?: (arrival: {
  readonly sessionId: string
  readonly fromContextId: string
  readonly data?: Readonly<Record<string, JsonValue>>  // intake answers, when any
  readonly toolkit: TendToolkit                        // like command invocations
}) => Effect.Effect<void, unknown>
```

Runs in the **receiving** context's trusted runtime, at the runtime's
existing transfer choke point, for **every** transfer in — user drag or
another context's `toolkit.sessions.transfer`. **A programmatic transfer MAY
carry `data` too**: `transfer` takes the same optional field the user path
does, bounded identically, and the hook hands it on unchanged — a context
moving a session it already knows something about has no reason to be made to
open a second door. Nothing supplies `data` by default, so handlers treat it as
optional on either rail. (This corrects an earlier draft of this section, which
said programmatic arrivals carry none; the code has always passed the field
through, and decision 3 of 2026-07-26 keeps it.)

Ordering: the hook runs **before** the registry commit; if it fails, the
transfer fails, nothing moved, and the UI's existing mutation
retry machinery (`session-mutation-coordinator`, `awaiting-snapshot`,
retained retry) applies verbatim — the retained intent keeps the answered
data, so retry re-runs the handler with the same answers. Handlers own their
idempotence across retries, same documented discipline as
`onSessionCreate`/`onSessionCleanup`. (The alternative — commit first, hook
after — needs a brand-new error surface for "moved but the context choked",
and silently losing the user's typed answer on failure is worse than a
visible failed move. See open question 1: this ordering also means a context
*can* refuse an arrival, which is a product stance to confirm.)

**The intake.** What a context wants asked when a session arrives by user
gesture — declared as, of course, a component list:

```ts
toolkit.setIntake(components: readonly BoardInputComponent[])  // sibling of setBoard
```

- Same compiler, same schema, stored beside presentation/board, same
  lifetime. Capped small (≤16 components / ≤4 KB compiled): it is one
  question at a door, not a form wizard.
- The compiled document rides the snapshot inline on the context payload
  (`intake?: {revision, document}`). Inline, not summary+fetch like the
  board, deliberately: the drop gesture must not block on a mid-gesture
  round trip — especially to a remote home. The cap is what makes inline
  honest.
- Dynamic content without per-drop RPC: the context's own watcher re-calls
  `setIntake` whenever its world changes (the same way it keeps its board
  fresh) — e.g. refreshing a `select`'s options. Tend never computes intake
  content; it only renders the latest declaration.

**The UI flow** (the only place a new surface appears):

1. User drags a session card onto an eligible context (unchanged
   eligibility rules; after F6 this is the only move path — but the trigger
   hangs on *transfer*, not on the gesture, so any future move affordance
   inherits it).
2. Target context has no intake (or its document fails to decode) → transfer
   fires immediately. **Today's behavior, byte-for-byte.** Degrading, never
   blocking: a broken intake skips the question (handler sees `data:
   undefined`, which it must tolerate anyway), it never traps the move.
3. Target context has an intake → **no transfer is issued yet.** The drag
   visual releases; a small floating intake panel opens anchored to the
   target region: machine-print eyebrow ("Reviewers · on arrival" —
   context title, Tend's voice), the context's components rendered by
   `ArtifactRenderer` (its `note`/`ask` question in hand voice — the context
   speaking), and two machine-print Tend affordances: **Move** and
   **Cancel**. Tend owns the commit affordance; the context owns the
   question and inputs. The context's components need no `button` — on
   Move, Tend collects every bound value (`interactionData()`, existing
   logic) and calls `transferSession(sessionId, toContextId, data)`.
4. Cancel / Escape / click-away → panel closes, nothing anywhere changed.
   The session never left its context; there is no limbo state, no daemon
   knowledge that a question was ever on screen. Answers are **per-move
   ephemeral** — handed to the handler once; if the context wants them
   durable it persists them itself (manifest, board note, session rename).
   Tend stores rendering, never meaning.
5. Attention model: untouched. The panel is the completion of the user's own
   gesture, not an agent stealing focus — consistent with the landing's
   "you step in only when it matters."

**Wire delta:** `TransferSessionInput` gains optional `data` (same bounds as
P1) — a body extension on the existing `/v1/sessions/transfer` route.

**Remote homes:** the intake document arrives on the per-home snapshot like
everything else (canvas-stream decoder addition, same strictness); the
transfer already routes by the session's home; the hook runs in the home
daemon where the context lives. Transfers stay within one home (unchanged
scope). No relay, no special remote path — same stance as board authoring.

## 3. The operator's two examples, with zero domain features in Tend

**F5 — "moving a session to Reviewers should ask which PR"** (everything
below is `examples/contexts/reviewers`, userland):

```ts
// in setup():
setIntake([
  { type: "note", properties: { text: "which PR should this one review?" } },
  { type: "text-input", properties: { label: "pull request", binding: "pr" } },
  { type: "text-input", properties: { label: "anything to focus on?", binding: "instructions" } },
])
// in the definition:
onSessionArrive: ({ sessionId, data, toolkit }) => {
  const pr = typeof data?.pr === "string" ? data.pr.trim() : ""
  if (pr.length === 0) return Effect.void        // programmatic arrival — accept quietly
  return toolkit.sessions.sendInput({ sessionId,
    input: reviewPrompt(pr, asString(data?.instructions)) })
}
```

The watcher variant swaps the `text-input` for a `select` whose options it
refreshes from `gh pr list` — options are strings the *context* computed.
PR Babysitters is the same shape: intake asks which PR to babysit,
`onSessionArrive` writes its manifest and prompts the session. The word "PR"
appears only in userland strings and userland bindings. Tend shipped: a
lifecycle hook, a component list, a data-carrying transfer.

**F7 — "Start worker should be a custom button the context controls"**
(`examples/contexts/workers`):

```ts
setPresentation({
  status: { text: "Ready", tone: "positive" },
  components: [
    { type: "row", children: [...] },  // e.g.:
    //   note("spin one up — each gets its own workspace")   ← hand voice
    //   button("Start worker", actionId: "start-worker")    ← rendered in
    //     Tend's artifact-action voice, placed where the author put it
  ],
  actions: [{ id: "start-worker", run: () => sessions.create(...) }],
})
```

The context now decides copy, placement, grouping, an explanatory hand note,
a `sketch` underline if it wants ceremony, a `session-ref` pinning the
session it most cares about — composed from the closed vocabulary, rendered
in Tend's voice. Not a hardcoded Tend button; not context CSS either.

## 4. What changes where

| Layer | P1 (payload) | P2 (presentation components) | P3 (arrival + intake) |
| --- | --- | --- | --- |
| Daemon (`src/`) | route body + handler arg + bounds | schema field, reuse board compiler, snapshot inline doc | `setIntake` (mirror `setBoard` state), snapshot field, `TransferSessionInput.data`, hook at runtime transfer choke point |
| Shell (Tauri/`uds.rs`) | none (existing route; verify body passthrough) | none | none — intake rides the snapshot; transfer route exists. Verify the uds allowlist doesn't constrain bodies; expected: paths only |
| UI (`ui/src/`) | `client.ts` signature, `dispatchAction` data, `ask`/`button` payload | `ContextRegion` renders doc via `ArtifactRenderer`, legacy fallback, scale CSS | drop-path branch, intake panel component, coordinator carries `data` through retry, canvas-stream decode |
| Examples | — | migrate workers | reviewers + pr-babysitters adopt intake |

Gates as usual: `bun test` (509 baseline), `check-types`, cargo suite
untouched-but-run.

## 5. Slices and honest cost

**F7 is much cheaper than F5, and P1 is shared foundation for both.**

- **Slice 1 — P1 + P2 (ships F7 alone):** one focused implementation
  session. Small daemon delta (a schema field, compiler reuse, a body
  decode); moderate UI delta with the renderer doing the heavy lifting;
  fallback keeps every existing context working untouched. Also
  independently valuable: board `ask`s gain typed answers.
- **Slice 2 — P3 (ships F5):** roughly 2–3× slice 1. The daemon side is
  mechanical (mirror `setBoard`, one hook at one choke point); the cost
  center is UI — a new panel surface that must feel like Tend (design QC
  against the landing voice), the drop-path branch, retry-with-data, and the
  test matrix (no-intake unchanged-behavior, cancel, decode-failure
  degradation, handler failure + retry, programmatic arrival, remote-home
  snapshot carriage). Live remote verification wants the devbox up, same
  gating as board step 4.

Recommendation: ship slice 1 first. It's the cheap one, it fixes the CTA the
operator is looking at daily, and slice 2 then lands on proven rails.

## 6. Rejected, and which law each violates

1. **"Add a PR picker to the move flow" / any `pr` field on transfer** —
   violates law 1 (domain-free). The general shape is *typed data riding a
   transfer into a context-owned handler*; which question gets asked is
   forever userland.
2. **Contexts ship HTML/CSS/React for their region** — violates law 3 and
   the two-voices rule; it's also an injection surface. Closed vocabulary,
   Tend's renderer, author composition — same trade the boards made and the
   landing demo proves sufficient.
3. **A Tend-side action-style template** (`variant: "primary" | "hero"`,
   icon enums, placement slots on presentation actions) — violates law 2:
   that's Tend curating a template the author picks from, the exact shape of
   the rejected `area` hints. Composition of components gives strictly more
   control with zero new enum surface.
4. **Inline the context board on the region as the F7 answer** — either
   breaks the calm-glance promise or forces Tend to excerpt the board,
   violating law 2 (Tend deciding layout). Same substrate, separate
   author-controlled mount point instead. (§2 P2.)
5. **A "pending arrival" limbo state in the registry** (session held in
   transit while the question is open) — new durable state machine, cancel
   semantics, and crash-recovery surface, bought for nothing: asking *before*
   any mutation makes cancel free and crash-safe. Rejected on simplicity, not
   law.
6. **Post-move board-`ask` as the F5 mechanism** (transfer immediately;
   context raises an ask on its board; chip pulses) — not a law violation,
   and P1 makes it *work* today; rejected as the primary UX because it turns
   one gesture into four (drag, notice chip, open board, answer) and loses
   the moment where the user already has intent in hand. It remains the
   natural fallback a context can use for arrivals that came without answers.
7. **UI-invocable context commands as the input rail** (unify actions and
   commands now; buttons reference `commandId`; Tend renders forms from the
   command's input JSON-schema) — deferred, not rejected. It is the deeper
   unification, but it drags in a caller-identity union (`session` vs
   `user`), output presentation, and schema-driven auto-forms — and
   auto-generated forms are a renderer template in disguise (law 2 adjacent),
   where intake components are author-composed. If the rails converge later,
   P1's payload shape is the compatible substrate. Revisit when something
   pulls.

## 7. Routine calls made here (so review can focus)

- Hook fires on **all** arrivals; the intake question only on the user path.
- Intake answers are **ephemeral**; persistence is the context's job.
- Broken/oversized intake **degrades to no-question**, never blocks a move.
- Inline `ask` (presentation or intake) does **not** drive attention chips.
- Caps: presentation components ≤24/8 KB; intake ≤16/4 KB; action data
  bounded like artifact interaction data.
- Legacy `actions` auto-buttons remain as fallback until the examples
  migrate; `presentation.text` is deprecated in place (never rendered
  today).
- Intake rides the snapshot inline (no fetch route), board stays
  summary+fetch — different sizes, different calls.
- No new Rust/uds surface in either slice.

## 8. Decisions (Brian, 2026-07-25) — CLOSED, do not relitigate

1. **A context MAY refuse an arrival.** `onSessionArrive` runs before the
   registry commit; a failing handler fails the move, nothing moved, and the
   existing retained-retry mutation UI applies with the typed answers
   preserved. Trusted context code already owns launches and cleanup.
2. **The intake is a panel, shown before the move.** Drop opens the floating
   panel anchored to the target region; the session stays put until Move.
   Cancel/Escape/click-away means nothing happened anywhere — no limbo state.
   The inline-on-region variant is rejected: it makes Cancel a lie.
3. **Sequencing: slice 1 (P1+P2, ships F7) after the local test pass
   completes.** Slice 2 (P3, ships F5) follows on proven rails. Neither is in
   the current fix batch.

The original open questions, for the record:

1. **May a context refuse an arrival?** With hook-before-commit, a failing
   `onSessionArrive` fails the move (visible failed mutation + retry, answer
   preserved). That grants contexts a veto over a user gesture. My
   recommendation is **yes** — trusted code already owns launches and
   cleanup, and the failure UX is the existing retained-retry path — but
   "the user's drag can be refused by code" is a stance only you can set. If
   no: hook moves after commit and we design a quieter failure surface
   (margin-note error on the region).
2. **Is the intake panel allowed to be modal-ish?** It never steals focus
   (user-initiated), but it is the first Tend surface that interposes on a
   gesture. If you want it even quieter, the alternative is: drop completes
   immediately and the intake renders *inline on the target region* (same
   components, same rails) until answered or dismissed — softer, but the
   session is then already inside the context before its question is
   answered, and cancel stops meaning "nothing happened." I recommend the
   panel; say the word and the inline variant costs about the same.
