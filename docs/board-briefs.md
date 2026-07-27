# Board implementation briefs

Companion to `board-api.md` (the design — read it first, it is binding) and
`agent-boards-plan.md` (substrate audit + attention model). One brief per
step; each is handed to an implementing agent verbatim. §5 decisions were
approved as recommended 2026-07-17: context boards YES, `group` ships,
ref annotations are always hand voice.

Shared rules for every step:

- **Anti-coupling rule from board-api.md §0 is law.** No component, property,
  or enum names a workflow concept. Refs point at Tend entities by id only.
- **Two voices:** hand voice (`--hand`) ONLY on author-meant content (note,
  plan items + whys, sketch labels, ask questions, group titles, ref
  annotations). Machine receipts (pin bodies, code, chips, stamps' mono
  variant, provisioning-style UI) stay print. Reuse existing stamp /
  margin-note / chip styles; sketch idioms follow the SVG path style of the
  landing vignettes (`site/index.html`, `.vig` figures — freehand cubic
  paths, 1.6px strokes, no straight lines).
- Unknown component types keep degrading to the existing visible fallback.
- Gates before reporting (from `tend/`): `bun test` (509 baseline, 0 fail),
  `bun run check-types`, `cd src-tauri && cargo test && cargo check` (86
  baseline; Rust untouched in steps 1–2).
- Do NOT commit/push/install dependencies. Run everything from `tend/`.
- happy-dom gotchas: `onInput` not `onChange`; native keydown via ref;
  two-step `querySelector` (no `:checked` in lists); `await act(async () =>
  {})` after settings Save clicks; injectable promise waits, no fake timers.

## Step 1 — renderer vocabulary (pure UI)

Everything lands in `ui/src` (ArtifactPanel.tsx + tests, styles.css,
visual-fixtures.ts, client.ts types only if needed). No daemon changes.

New component types rendered by `ArtifactPanel`:

1. `note` — props `{text: string, size?: "small" | "regular" | "large",
   tint?: "ink" | "green" | "brick"}`. Multi-line handwriting (Caveat),
   sizes ~14.5/16.5/21px matching the landing vignette scale.
2. `plan` — props `{title?: string, items: [{text: string, state: "open" |
   "done" | "crossed", why?: string}]}` (≤64 items). Hand-drawn checkbox +
   tick / strike SVGs — port the exact path idioms from the landing `.bp-item`
   figures. `why` renders as a smaller hand aside. Title in hand voice.
3. `pin` — props `{title?: string, text: string}`. Mono print card (the
   two-voices contrast). Preserve whitespace; horizontal scroll inside the
   card, never the panel.
4. `sketch` — props `{idiom: "boxes-arrows" | "ring" | "underline" |
   "margin-arrow", labels: readonly string[]}`. Canned SVG idioms only:
   - `boxes-arrows`: labels become a chain of hand-drawn boxes joined by
     arrows (vertical stack on narrow widths).
   - `ring`: rings labels[0] (the landing "review a PR" ring).
   - `underline`: hand underline beneath labels[0].
   - `margin-arrow`: arrow + labels[0] as a margin annotation.
   Wrong label count for an idiom → render what's usable, never throw.
5. `ask` — props `{question: string, actions?: [{id: string, label: string}]
   (≤4)}`. Hand-voice question + the existing needs-you stamp treatment;
   each action renders as a button dispatching through the EXISTING artifact
   interaction path (`componentId` = the ask component's id, `actionId` =
   the action's id, empty data) — zero new plumbing.
6. `session-ref` — props `{sessionId: string, label?: string, note?: string}`.
   Renders the machine-print chip: live display name + activity-derived stamp
   (reuse the session-card stamp classes) resolved via a NEW panel capability
   (below); click calls `onOpenSession(sessionId)`. Unresolvable → ghosted
   chip with quiet mono "gone" (archived sessions: "archived"). `label`/`note`
   are hand-voice annotations beside/under the chip — ALWAYS hand (decision).
7. `group` — props `{title?: string, collapsed?: boolean}` + `children`.
   Hand-voice title, transparent frame (no card-on-card), collapsible with
   local UI state seeded from `collapsed` (author hint, user toggle wins for
   the lifetime of the panel instance).

Layout is composition — no Tend-imposed zones (amended by Brian 2026-07-17;
an earlier `area: left | right | full` hint system was rejected as a static
template). The document tree alone drives layout: authors nest `row`/`stack`/
`group` arbitrarily and the renderer honors the nesting at any depth; `row`
children flow horizontally and wrap on narrow widths, `stack` vertically.
Optional `weight?: number` on direct `row` children (flex-grow ratio) if the
existing row implementation makes it trivial. User-driven state (group
collapse) wins over author hints for the panel instance.

Panel contract change (the only structural one): `ArtifactPanel` gains
optional props `resolveSessionRef?: (sessionId: string) => TendSessionRefView
| undefined` and `onOpenSession?: (sessionId: string) => void`, where
`TendSessionRefView = {displayName?: string, id: string, activity?: …,
lifecycle?: …, archived: boolean}` (define in client.ts next to the session
types). App.tsx wires them from the snapshot it already holds (search all
contexts' sessions; archived sessions come from nowhere in the snapshot — an
id not found resolves `undefined` → "gone"; a found session with
`archived: true` → "archived") and from its existing open-session code path.
`visual.tsx` provides static mocks. When the props are absent (generic
artifact panel usage elsewhere), `session-ref` renders the ghost form —
never crash.

Fixtures + QC (acceptance = the landing vignettes):
- `visual-fixtures.ts`: one board artifact fixture per landing vignette
  (explain-a-diff, plan-the-work, review-a-PR, diagram-the-infra,
  sketch-the-schema) + the fleet board (groups of session-refs with hand
  annotations, one ghost ref) + a mixed-voice board (pin inside notes).
  Wire them into a visual state reachable from `/visual.html`.
- Browser-QC REQUIRED: run the vite harness (`bun run dev`, port 5173), use
  playwright to screenshot each fixture in light AND dark, and compare
  against the corresponding `site/index.html` vignettes (screenshot those
  too). Save captures under `docs/ui-audit-2026-07-17/boards/`. Report every
  visible divergence from the landing aesthetic you did not fix (stroke
  weight, tint, spacing, font sizes).
- Tests (`ArtifactPanel.test.tsx`): render assertions per type incl. hand/
  print class placement; plan state idioms; sketch idiom label handling
  (incl. wrong-count); ask interaction dispatch payload; session-ref resolved
  chip + click + ghost + archived + missing-props ghost; group collapse
  toggle + author hint; area layout class assignment; unknown-type fallback
  unchanged.

## Step 2 — board placement + agent sugar

1. **Reserved board.** `artifactId === "board"`, lifecycle `active`, is THE
   board for a session — a UI convention, no daemon change. Session rows whose
   snapshot artifact summaries contain it show a quiet mono `board` chip
   (exact visual language of the landing hero: mono, muted, bordered).
2. **Opening.** The chip opens the session's EXISTING artifact surface
   pre-selected to the board artifact (skip the chooser). If the artifact
   surface machinery doesn't support pre-selection, add it — do not build a
   parallel board window.
3. **Attention.** If the board document contains an `ask` component, the chip
   renders the call state (brick + subtle pulse, from the landing hero) —
   UNLESS the user is engaged with that session (its artifact surface or
   terminal window open — reuse whatever engagement state App already tracks
   for those surfaces). The suppression is UI-side per the plan's attention
   model; the daemon carries nothing new. The board never auto-opens; the
   in-place peek from the hero mock is OUT of scope for this step (later).
   `ask` presence is computed from the artifact summary alone if possible; if
   the summary doesn't carry component info (it doesn't — check
   `TendArtifactSummary`), fetch board documents lazily: only for sessions
   whose summaries show the board artifact, refetching when its `revision`
   changes. Cache by (sessionId, revision) so canvas re-renders don't refetch.
4. **Agent sugar — pi `board_update` tool.** In
   `examples/profiles/pi-personal-subscription/` (wire-client.ts +
   pi-extension.ts, the existing artifact producer): a tool taking the
   semantic component list (the step-1 vocabulary, validated), compiling the
   `ArtifactDocument` (generate stable component ids from list positions,
   root `stack`), and create-or-updating artifact `"board"` with an
   optimistic-revision retry loop (fetch current revision on conflict, retry
   ≤3). Follow the file's existing tool-definition conventions exactly.
5. Tests: chip presence/absence from summaries; chip → surface pre-selection;
   attention call + engagement suppression (fixture-driven); lazy fetch +
   revision cache behavior; board_update compile + retry loop (mock wire).

## Step 3 — context boards

1. **Daemon.** `toolkit.setBoard(components)` for context code (alongside
   `setPresentation` in `src/context.ts` / `src/runtime.ts`): validates
   through the EXISTING artifact document schema (compile the semantic list
   daemon-side with the same compiler shape as board_update — extract a
   shared pure module under `src/` if trivial, else duplicate the small
   compiler and note it), stores per-context (persist alongside the existing
   registry the way presentations are handled — study how presentations
   live and mirror; if presentations are memory-only, context boards are
   memory-only too, same lifetime rules).
2. **Wire.** The canvas snapshot's context payload carries only a summary
   `{board?: {revision: number, attention: boolean}}` (attention = an `ask`
   is present — computed daemon-side here, where the document lives). The
   document itself is served by `GET /v1/contexts/:id/board` following the
   existing daemon-host route conventions + uds.rs allowlist addition (mirror
   the session-artifact route pattern EXACTLY — path validation included).
   UI decoders: snapshot summary + board document (reuse artifact document
   decoding), with the same strictness as everything else in tauri-client.
3. **UI.** Context region header gets the same quiet `board` chip (call
   state driven by summary.attention, suppressed while that context's board
   surface is open); opens the board in the existing artifact-surface chrome
   rendering the fetched context board document. `ask` actions on a context
   board dispatch `invokeContextAction(contextId, actionId)` (existing rails)
   instead of the artifact interaction path — ArtifactPanel gains an optional
   `dispatchAction` override prop for this; when absent, behavior is
   unchanged.
4. Remote homes: context board summaries ride the per-home snapshots
   automatically; the document fetch routes by the context's home through
   the existing entity→home routing. Verify with a test (remote context board
   fetch carries the `home` argument).
5. Tests: toolkit validation errors (component list → schema rejection);
   snapshot summary round-trip; route + allowlist (Rust uds test mirroring
   session-artifact route tests); UI chip/attention/suppression; context
   `ask` → context action dispatch; remote-home routing.

## Step 4 — first real producer (SHIPPED, one assertion still live-only)

pr-medics keeps a fleet board: one `group` per PR a medic is out on, holding
that medic's live `session-ref` and its failing checks as a `pin` receipt; a
`plan` for everything nobody is on; an `ask` — only when a medic could actually
be dispatched — whose action is the same context action the presentation button
runs. It is authored by `buildFleetBoard`, a pure function in the context, and
written through `toolkit.setBoard` from the watcher and again the moment the ask
is answered.

`setBoard` takes the list `board_update` takes and compiles it with the same
compiler, so the local proof is: the same list is compiled by `src/board.ts` and
by the pi profile's copy and the documents compared, then decoded through the
artifact schema `setBoard` decodes with. What remains live-only is that the
board *renders* on a canvas fed by a devbox home — the chip, the resolved refs,
the ask dispatching back. Nothing about the authoring is unproven.

The bounds are the interesting part: a `plan` takes at most 64 items and a board
at most 512 components, and both refuse rather than truncate, so a fleet of 200
open PRs would have failed inside the watcher's catch-all and simply stopped
updating the board. The producer holds both bounds itself and says what it left
out.
