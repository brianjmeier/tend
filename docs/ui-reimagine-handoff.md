# UI Reimagine — Handoff

State at handoff, 2026-08-13. Branch `claude/ui-reimagine`, built in the
worktree `/Users/brianmeier/dev/tend-wt-ui`. **MERGED to local `main`
2026-08-13** as `00d44c2d`, on top of the workers-collaboration build
commit `44f59213` (main had moved past the fork point, so it was a real
merge, not the fast-forward this paragraph originally predicted; the
resolutions are described under "The merge", below). Nothing is pushed.
The design record — diagnosis, laws, and the
remaining §5 decisions — is `docs/ui-reimagine.md`; this file is the
working state a fresh session needs on top of it.

## What the branch is

Twenty commits from `bc656506` to `1530dcc0`. The baseline `bc656506`
snapshots the then-uncommitted workers-collaboration build from the main
checkout — it was the other session's WIP, frozen so this branch had
ground to stand on. Everything above it is the UI arc:

- `7b6751c4`..`5772ac31` — the authored middle: tokens, ActionButton,
  CardShell, the default region draw, one CTA vocabulary, the `@ui/`
  shared component layer first-class, the calm pass (dark default,
  layer by value).
- `ffec53b9`..`2c229cb8` — the fold: one collapse grammar, then
  **CardStack** — stacked cards, clockless (all motion is CSS
  transitions between two class states; pressed cards are sealed with
  `inert`, not removed, so every test is synchronous).
- `581d72e2`..`f099c469` — the plate: the stack's one always-visible
  handle (name + drawn line + count + fire); heights are measured
  pixels, never `fr` interpolation; pile z-order; child-combinator
  scoping for nested stacks; the nameless plate is a full-width drawer
  seam.
- `4beb2ddb`..`d0551cc5` — trees and growth: non-linear PR stacks as one
  navigable tree (runs flow flat, forks fold in place); deck interiors
  are real session cards; a ResizeObserver keeps a stack's measured
  height live so growth inside an open section glides instead of
  clipping.
- `61b50549`..`1530dcc0` — the three layers (see below), reviewed by a
  four-angle simplify pass, plus **PullRequestStack** and the
  de-stuttered fold speech.

## The three layers

The kit (`ui/src/tend-ui.tsx`, module `tend/ui`, resolved via tsconfig
paths — it is ONE file; splitting it touches the shared-copy carrier,
deliberately not done) serves three hands:

1. **Templates** (`examples/contexts/*/tend.view.tsx`) — each is a
   single thin component of domain knowledge only. The PR twins are ~25
   lines each (`act`/`cta`/`empty` + types); workers is "group by
   project" + an empty state.
2. **The high middle** — split by Brian's ruling (2026-08-13): a policy
   about a *workflow* is source we give the user, never a `tend/ui`
   export ("Tend renders the workflow; it never defines one" —
   AGENTS.md), while a policy about *drawing* stays in the kit. So
   `PullRequestStack` — the whole GitHub policy: CI tone/chips,
   CTA→dispatch, session join, branch-name chaining (cross-repo never
   parents), the `PullRequest` structural floor — moved out to
   `examples/ui/pull-request-stack.tsx`, the shared template-side layer
   the twins import as `@ui/pull-request-stack` (§9's shared `ui`
   directory beside the contexts root); it composes the kit and names no
   class of its own, so the stylesheet is unchanged and the ratchet
   sweeps it with the templates. The generic policies stay pinned on
   `tend/ui`:
   - `TreeStack` + `treeOf` — any forest as navigable stacks; cycles and
     orphans root their own tree (nothing hidden). Owns its
     `SessionList` container and the `unplaced` tail.
   - `GroupedSections` — file under folding sections, groupless last
     under `ungrouped`, plain list when nothing groups.
   - `useSessionIndex` — the draw↔session join: card `key` first (read
     through `readCardSlot`, the one reader of the pinned card shape),
     caller's fallback after; `unplaced` keeps the nothing-hidden law.
3. **Primitives** — CardStack (the fold), Section (+ new `speech` prop:
   aria says "Stack #40", never "Stack Stack #40"), Disclosure,
   CardShell, SessionCard/Row/List, chips, buttons; hooks
   `useContextView` / `useDispatch`.

One strength ladder (`strongestToneOf`, internal) ranks tones everywhere;
only warning/critical mark a fold, narrowed inside Section.

## Laws and invariants (tested)

- Pins are two-directional: every `tend/ui` value export is promised in
  `src/context-view-surface.ts` and vice versa
  (`ui/src/tend-view-runtime.test.ts` enforces both). New export ⇒ add
  to the list.
- Templates ratchet (`examples/contexts/templates.test.ts`): template
  sources may not use kit classNames (list includes `card-stack`,
  `tree-stack`, `tend-section`…). Kit styles live in
  `ui/src/styles.css`; components hand the stylesheet numbers
  (`--stack-lift`, `--stack-height`, `--under-height`, `--tree-depth`),
  the stylesheet owns every pixel.
- Sealing is `inert` + `aria-hidden`, asserted synchronously — no
  act-sleeps, no `waitFor` against component timers (RTL `waitFor`
  polling starves under bun's act wrapper; never trust it there).
- CardStack is clockless: one synchronous `open` state; CSS transitions
  between class states; the only clock-like thing is a ResizeObserver
  (event-driven, fires only when layout changes).
- All `--open` CSS rules bind through child combinators — stacks nest,
  and a descendant selector holds a pressed inner stack open.
- `grid-template-rows: 0fr↔1fr` is unusable for choreography (fr
  interpolation collapses ~66% in the first ~13% of the duration);
  heights glide between measured pixels instead.
- Fires bubble (strongest warning/critical marks the pressed plate);
  active never bubbles. Counts ride the plate. Nothing hidden: unplaced
  sessions always render; unreachable tree items still root.
- Two homes for preferences, and the split is by what they are about:
  the settings document holds canvas-wide preferences the daemon serves
  (`contextOrder`, `appearance`, the directories), while the renderer's
  own storage — one JSON document under `tend.canvas`
  (`ui/src/canvas-preferences.ts`) — holds the per-context drawing
  preferences the daemon has no business knowing: which regions are
  closed into their title bar, the card order a person dragged into
  each one, and the appearance stand-in that keeps the first frame of a
  launch from flashing the wrong ramp.

## Gates

From `/Users/brianmeier/dev/tend-wt-ui/tend` (zoxide resets cwd — always
`cd` explicitly):

- `bun test` — 1443 tests; exactly ONE known red:
  `src/daemon-sidecar.test.ts` "SIGTERM bounds a real daemon…" — it is
  the other session's territory, pre-existing on the baseline;
  deliberately not fixed here.
- `bunx tsc --noEmit` and `bunx tsc --noEmit -p ui` — both clean.
- Visual: `cd ui && bunx vite` → http://localhost:5173/template-visual.html
  (the REAL kit + templates over staged data; only the data is fake).
  Landing: `python3 -m http.server 4173 -d site`. Screenshot rounds
  live untracked at the worktree root (`round*.png`).
- Slow-motion animation QC: CDP `Animation.setPlaybackRate 0.125` +
  timed screenshots (see round11/round12 methodology) — string gates
  can't see motion or CSS-only seal leaks; browser QC every visual
  change.

## Do not

- Do not run `bun run tauri:dev` from this branch — it would retire the
  installed daemon and adopt `~/.config/tend/` (out of bounds until the
  five-verbs cutover, which is a DIFFERENT arc on `claude/fresh-canvas`).
- Do not push anything; local only.
- Do not "fix" the daemon-sidecar red.

## The merge (2026-08-13)

`44f59213` committed the complete workers-collaboration build; the merge
resolved four semantic overlaps in its favor or the branch's, whichever
was the later deliberate rework: `tend-ui.tsx` / `tend-ui.test.tsx` /
`template-visual.tsx` / `tend-view-runtime.ts` took the branch (built on
top of the mail work, adds ArrowUpRight + SessionRow), `acceptance/`
took main (the branch's copies were stale snapshots), the examples took
the branch (its view rework preserves Arc R's object-first + lifecycle
invariants — verified), `context-view-surface.ts` is the union, and one
silent mismerge was repaired by hand: the B3-era App-level mail-drawer
test was deleted to match the branch's design (the default card glances;
`SessionMail` stays published for views that want it — its coverage
lives in `tend-ui.test.tsx`). Merged-tree gates: `bun test` 1436 pass /
10 skip / 1 known red (the SIGTERM test), acceptance suite 18/1/0,
`check-types` clean, cargo 72/0.

## The SDK hardening underneath (same day, commit `44f59213`)

The kit now sits on the amended law — read
`.scratch/workers-collaboration/sdk-firmness.md` for the full map. In
one line each: `sessions.send` is the tenth verb with `messages`/`await`
as kind-split catalogue reads; context `commands` became `actions` (one
targeted migration error, no alias); actions know their wire-verified
`caller` and may declare `access: "user"`; mail is durable bounded
speech (16 KiB / 1,000 msgs / 1 MiB, refuse-on-full, parked waits);
archive/kill/restore dispatch the recorded lifecycle owner's hooks on
one fail-closed path; Brian's Workers roster (no cap, intent-first,
cascade + crash-safe clone reclamation) and the object-first PR/planner
contexts ride on it; the Pi `tend` profile hard-disables subagent
surfaces. The live-acceptance runbook became `tend/acceptance/` — an
opt-in integration suite (`TEND_ACCEPTANCE=1 bun test acceptance/`,
real daemon + scripted credentialed agents) that already caught one
shipping blocker (Tend session ids validated against Pi's UUID shape)
and one silent fan-in undercount. Known flag for daily driving: a
mailbox never drains while its session lives — a weeks-old coordinator
can hit the cap and make senders refuse (watch at CP-3).

## Next steps (Brian, 2026-08-13)

1. **Website**: update `site/` to the new UI; remove the experimental
   board that ships off-by-default; fix the demo so it makes sense —
   it currently moves a session from Workers to Reviewers, and it
   should move it to Babysitters.
2. **Codex CLI review + devbox test**: have Codex review the latest
   commits (`44f59213` + `00d44c2d`) so Brian can start using the
   build, and run the residual live checklist on the devbox
   (`~/dev/ai-sharing/brian-setup/tend/docs/live-acceptance.md`,
   P1–P3 + L1–L4).

## Open threads

- `ui/fold-variants.{html,tsx}` — the uncommitted design board that led
  to CardStack. Superseded; delete once Brian says so (S0/D0 panels
  already render unstyled).
- `docs/ui-reimagine.md` §5 — six decisions still awaiting Brian (draw
  shape, §13 amendment, stylesheet split, affordance exposure, living
  ground, icon-pin policy). §3.1 stylesheet split is the next natural
  infra arc.
- The nested Workers demo (`ui/src/template-visual.tsx`) shows the deck
  composition; the real parent/child workers consumer arrives with the
  workers-collaboration arc.
- `SessionRow` is published but no longer used by any shipped template
  (the deck deals full cards now) — keep or retire is a Brian call.
- The installed app (0.1.8) still renders none of this — it ships when
  Brian says so.
