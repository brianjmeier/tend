# 17 — Limitless session presentation: contexts speaking per-session

Type: decision
Status: resolved

## Question

Brian wants context-as-configuration to reach the session LIST: a context
should be able to map arbitrary outside-world data onto how its sessions
appear — grouping, relations, per-session state — without Tend ever learning a
workflow concept. Verbatim:

> "we should aim for context to configuration to allow this level of
> flexibility. I want the user to be able to control how it sees sessions based
> on outside-world data. For example: If there's a planner context that
> triggers a planning session everytime a ticket is assigned to you on linear,
> the project grouping on linear should be transferable to Tend visually
> gruping the sessions. In the reviewers or babysitters contexts, if there are
> stacked prs, that should also be visually clear on the list of sessions. If
> a PR has CI issues, same, etc etc. I want a Fable subagent to look for gaps
> with this and make sure we have this level of flexibility on the contexts
> configuration so the ui is trully limitless."

Constraints honored throughout: generic vocabulary only (board-api §0 test:
two unrelated workflows want it, neither appears in its name); no special case
for any example context (`core-imports.test.ts` ratchet); composition-only —
area hints stay rejected; session-list presentation must not depend on the
board (`boardEnabled` defaults off); context-authored presentation prints firm
(ticket 15), the agent's live voice stays the hand.

## Findings

### Inventory — every channel that shapes how sessions appear today

**Authored by context code (all region-granular):**

1. `setPresentation({status?, text?, actions?, components?})` —
   `status {text ≤80, tone}` renders as the region margin note;
   `components` (≤24, compiled ≤8 KiB, board compiler) composes the region
   strip; `actions` (≤8) render as buttons. **`text` (≤8×480) is accepted,
   stored, shipped on the wire — and deliberately never rendered on the canvas**
   (App.tsx: "explanatory copy competes with the sessions for the glance").
   Nothing in this call can address an individual session.
2. `setBoard(components)` — behind the region board chip; board-gated, so
   ineligible as list presentation by charter.
3. `setIntake(components)` — the question at the door; not list presentation.
4. `run(effect, {label})` failure line + `issue.detail` (≤240) — region error
   chrome only.

**Per-session levers a context technically holds (`toolkit.sessions`):**

5. `create({id})` — the author picks the session id, and because the model
   sorts sessions `id.localeCompare` (model.ts `replaceContexts`), **the
   permanent session identity is today's only ordering lever**. The reviewers
   example mints `reviewer-<sha256 prefix>`, so real order is effectively
   random.
6. `setDisplayName` — the only context-writable per-row text, but it is the
   user's rename slot: the same field, last writer wins. Encoding "CI failing"
   there fights the human for one string.
7. `transfer` — moving a session between contexts. **Context membership is the
   only real visual grouping that exists**, at region granularity.

**Per-session state NOT authored by the context:**

- `agentStatus` (≤160, one line) — set only by the agent *inside* that session
  via `set-status`; the capability attributes the write to the caller's own
  session, and no rail lets a context (or another agent) write it. Hand voice
  per ticket 15.
- `activity` (running/idle/requires-attention) — program adapter, 15 s lease →
  the state stamp. `lifecycle`, `issue`, `revivable` — system-derived.
- `artifacts` summaries → board chip (gated) + window sidebar.

**Renderer (`ContextRegion` → `session-grid`):** a flat list of `SessionCard`s
in id order. A row shows: title (displayName ?? id), agent-status line (hand),
issue sentence, derived state stamp, board chip, revive/reply/rename/archive.
No headers, no indentation, no authored marks, no ordering hook. Both wire
decoders (daemon Effect schemas; the renderer's exact-keys hostile decode in
`canvas-stream.ts`) pin the shape — nothing can be smuggled; every new field
is a deliberate two-sided protocol extension.

### Gaps against the three scenarios

**(a) External grouping (Linear projects → visual clusters).** Nothing exists
inside a region. Workarounds are all bad: one context per Linear project means
writing context *directories* to disk from a watcher and waiting for the
reload tick (heavyweight, region proliferation, ids leak into config); or
prefix-encoding the project into ids/display names to exploit the
lexicographic sort (permanent identity misused as a sort key, collides with
the user's rename). **Missing: a group channel with printed group headers.**

**(b) Relations between sessions (stacked PRs → visible structure).** No rank,
no indent, no edge, no shared label. Order is id-lexicographic, full stop. The
board could draw a stack, but it is experimental/off, and the session-refs
teardown (board-api header: live session chips are a recorded loss) means even
the board cannot show *live* session groupings anymore. **Missing: any
authored ordering/structure channel on the list.**

**(c) Per-session external state (CI failing → a mark on the row, authored by
the context).** The row's marks today are agent-voiced (`agentStatus`),
system-derived (stamp, issue), or user-owned (name). The session's own agent
often *cannot* know its PR's CI state — and doctrinally shouldn't have to
carry the context's job. **Missing: context-authored per-session badge/tone.**

**The generalization, in one sentence:** the outside world is session-granular
but the context's authoring surface is region-granular — the only per-session
visual state a context controls is *which region the card sits in*. That is
the whole structural gap; all three scenarios are instances of it.

## Proposal

One new optional field on the channel that already exists for exactly this
species of speech — `ContextPresentation` — rather than any new toolkit call,
wire route, or surface. It inherits the rails: revisioned, replaced wholesale
per publish, compiled/bounded, inline on the snapshot, memory-only (honest
fresh start after a daemon restart, per ticket 10's rationale), and it reaches
remote homes for free because presentations already ride each home's snapshot.

```ts
setPresentation({
  status: …,
  sessions: {                    // NEW — per-session annotations, keyed by id
    [sessionId]: {
      group?: string,            // ≤48 chars: printed header text; rows sharing it cluster
      rank?: number,             // sort key within group (rank, then id); absent ranks last
      depth?: number,            // 0–4: outline indentation within the group
      marks?: [{                 // ≤3 firm chips on the row
        text: string,            // ≤24 chars, one line
        tone: "neutral" | "positive" | "warning" | "critical",
      }],
    },
  },
  groupOrder?: string[],         // NEW — ≤32: authored header order; unlisted groups follow by first appearance
})
```

Bounds: ≤128 annotated session ids; a named byte budget for the whole
presentation (same mechanism as `MAXIMUM_PRESENTATION_DOCUMENT_BYTES`, its own
constant). **Unknown session ids are legal and silently unmatched** — the
watcher and the registry race by construction; an annotation for a session
that just transferred away must not fail the publish. Annotations are the
context's *opinion*, so they vanish with control: a moved session arrives at
its new context unannotated until that context speaks.

**How it flows (every seam named):** `ContextPresentationSchema` (context.ts)
gains the two fields → `ContextPresentationState.replace` stores them →
`CanvasContextPresentation` (model.ts: schema, `freezePresentation`,
`canvasPresentationsEqual`) carries them inline → renderer's exact-keys
presentation decode (canvas-stream.ts) admits them → `ContextRegion` joins
annotations to `context.sessions` **by id at render time** and partitions/
sorts; `SessionCard` takes an `annotation` prop and renders marks as firm
tone-colored chips beside the derived state stamp. **`SessionView`,
`CanvasSession`, the registry, and the agent rails change not at all** —
session identity and context opinion stay separate channels end to end.

**Renderer behavior:** no annotations → today's rendering, byte for byte
(the zero-config default is untouched). With annotations: ungrouped rows
first in today's order (a just-created session surfaces at the top before the
watcher's next tick, instead of hiding under authored structure), then groups
in authored order, each under a small printed header; within a group sort by
(rank, id) and indent by depth; marks print firm in the tone palette —
ticket 15's static family, no new voice. The derived state stamp is never
replaced or suppressed by authored marks: what Tend knows (running / needs
you / not running) stays Tend's to say.

**Doctrine audit:** every name is generic — group, rank, depth, mark, tone.
The two-workflows test passes per field: group = Linear projects AND test-shard
fleets; marks = CI state AND queue depth AND deploy freshness; rank/depth = PR
stacks AND migration phases. Board-api §0's "grouping is composition, not
schema" governs the board *document*, where the author owns the tree; the
session list is Tend's surface over live entities the author explicitly does
not compose (core-direction: sessions render "without requiring the context to
rebuild its session list"). Annotations keyed by id are that list's analog of
composition: the author supplies every meaning-bearing string and every order;
Tend supplies structure only. There is still no `groupBy` semantic anywhere in
core, no Tend-side polling of anything, and examples adopt the channel in
userland — the `core-imports` ratchet is untouched.

**Explicitly NOT proposed:**

- No author-controlled pixel layout, row templates, or arbitrary components
  inside a session row — the row stays Tend chrome (area-hints rejection
  stands; the board is where free composition lives).
- No per-row free-text line from the context — the line under the title is the
  agent's voice; marks carry short facts, the region strip and board carry
  prose. One channel per voice.
- No relation edges/arrows drawn in the list — a drawn edge is board material.
- No agent access to marks; agents keep `set-status`.
- No persistence of annotations; no filters/queries in core; no cross-context
  or canvas-level grouping (a session's region is its context).
- No change to session identity, ordering-by-id as the unannotated default, or
  the registry.

## Decisions for Brian

1. **Adopt the per-session annotation channel at all?** Rec: yes — it is the
   smallest closure of all three scenarios and of the generalization (the
   region-granular/session-granular mismatch), and it is pure presentation.
2. **Placement: extend `setPresentation` vs. a new `setSessionAnnotations`
   call.** Rec: extend `setPresentation` — same revision/replace/publish/
   inline/remote rails, one authoring moment per watcher tick, no second wire
   shape to keep honest.
3. **Include `depth` (outline indent) or ship group+rank+marks only?** Rec:
   include depth — you named stacks explicitly, and depth is pure structure
   (no references, no cycle rules, renderer-trivial); rank alone makes a stack
   an ordering, not a shape.
4. **Ungrouped rows before or after authored groups?** Rec: before — new,
   not-yet-annotated sessions stay visible at the top rather than appearing
   demoted, and the plain list remains the primary reading.
5. **May `rank` reorder the plain (ungrouped) list?** Rec: yes — ordering is
   presentation, and an author who computed an order shouldn't need a fake
   group to use it.
6. **Mark budget 3 × 24 chars?** Rec: yes — a mark is a glance token; anything
   longer belongs on the region strip or the board.
7. **The dormant `presentation.text` channel** (accepted, shipped, never
   rendered): leave, repurpose, or retire? Rec: leave untouched by this work —
   it is adjacent cleanup, not part of this vocabulary — but it should not
   survive unexamined forever.

## Answer

**Resolved 2026-08-02 by Brian, in two rounds — the second superseding most
of the proposal above.**

**Round one** (question round): adopt per-session presentation, extend
`setPresentation`, retire `presentation.text` now. On the depth question, a
correction, verbatim: *"This suggests you are thinking of an interface that
couples to the examples I gave. That should not be the case. The context just
allows the user to render whatever and the Tend SDK provides the primities."*

**Round two** (discussion): the annotation vocabulary was still too narrow —
Brian: *"nope, this should be waaay more general. Let's discuss something
closer to a React Library that provides components. The components are the
ones we already have, the title the board, the sessions, etc. The user is
given the current view as the default view but is free to pass a custom one.
FULL LIBERTY!"* The **context view library** is the design:

- A context may ship `tend.view.tsx` default-exporting a React component that
  owns the region's interior. Absent → today's default view. Crash → error
  boundary, default view, honest issue line.
- `tend/ui` exposes the primitives that already exist as `Tend.<Component>`:
  the session anatomy (`SessionList`, `SessionCard` with a `trailing` slot,
  `SessionTitle`, `AgentLine`, `SessionState`, `SessionActions`), region
  furniture (`RegionTitle`, `StatusNote`, `EmptyState`), authored content
  (`PresentationStrip`, `Artifact`, `Board`, `ActionButton`, `TextInput`,
  `Select`, `Checkbox`), atoms (`Chip`, `Stamp`) and hooks
  (`useContextView()`, `useActions()`). Users create and use any component
  of their own beside them — full liberty, plain JSX/HTML/CSS on the design
  tokens. **No `Tend.Handwritten`**: the hand voice stays the agent's alone.
- The wire carries **dumb data only**: `setPresentation({ data })`, arbitrary
  JSON, **no cap** (Brian: "remove the cap") — it rides every snapshot and a
  heavy payload is the author's rope. All presentation semantics live in the
  library; the group/rank/depth/marks annotation channel from the proposal
  above **dies before it is born** (what survives is props on components —
  `Chip`, `trailing` — where that vocabulary always belonged).
- Scope: the **region interior**; the region card, drag-and-drop, windows,
  search and canvas frame stay Tend chrome. A canvas-level view is the
  natural second step, explicitly not this ticket.
- `presentation.text` still retires (round one, unchanged).

Implementation chartered as [ticket 18](issues/18-session-annotations.md),
rewritten to this design.
