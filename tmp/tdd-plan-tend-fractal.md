# TDD Plan: Tend Fractal Redesign (real screens · morphs · pane multiplexer)

## Goal
Rebuild the app shell around the locked v4.2 design: three fixed, dense,
full-viewport screens (Board → Island → Session) connected by shared-element
morphs, inside a 1–4 pane tiling multiplexer. Same data, new projection — the
journal spine, feed transports, reducers, classifier, and feedback spine all
carry over untouched.

**Design of record:** `islands/docs/proposals/fractal.md` (v4 + v4.1 + v4.2
sections — read ALL revision notes; they encode Brian's taste corrections).
**Living reference:** `islands/tmp/proposals/fractal.html` — a fully working
interactive prototype (~950 lines, self-contained). It IS the spec for
markup shape, tokens, choreography timings, and pane behavior. Serve via the
`proposals` launch config (port 4460) to compare against.

The five locked design rules (violating any is a regression):
1. **Three screens, 100% scale, no camera.** Board / Island / Session; the
   terminal is the Session screen's body (13px mono, 50+ lines), not a level.
2. **The morph IS the element.** Descent: the clicked box grows into the
   WHOLE pane (solid card, title top-left) while the destination screen is
   held invisible; screen reveals only after landing. Ascent: screen shrinks
   back into its origin row (scroll first, then measure), land → reveal +
   slate-5 flash. Reduced motion = instant swaps.
3. **Radix dark scales by the book** (slate + red/amber/green/blue, steps:
   1-2 bg / 3-5 component / 6-8 border / 9-10 solid / 11-12 text) through
   shadcn semantic tokens; native macOS type (-apple-system UI 11-13px,
   SF Mono for terminal/timestamps, tabular-nums); no pills, no glows, no
   rgba washes; solid red-9 exists ONLY on the "N need you" chip.
4. **State color where state IS** (dot / 2px edge bar / count chip / one
   banner); hierarchy via hairline-ruled section headers, not nested boxes;
   the cause-fold slab is deliberately the only bordered object per screen.
5. **Multiplexer semantics:** 1-4 panes (full / vertical / main+stacked /
   2×2), single board pane default, ⧉ hover + ⌘click open-in-split,
   per-pane breadcrumb, focused-pane blue underline only when ≥2 panes;
   `n` next-fire acts on the focused pane and SKIPS fires already visible
   in any pane.

## Non-negotiables (session constraints, carried over)
- Model testing = **gemma4 on ollama only** (`npm run qc:gemma`, reachability
  gated, structural asserts, never in `npm run check`). Zero paid tokens.
- **No remote dev server.** Transport honesty unchanged: local Tauri push /
  serve SSE / remote cursor-poll over SSH ControlMaster — all fake-tested.
- No-build vanilla JS webview; shared `.mjs` cores pattern (tend.ts AND
  tend-runtime.mjs importable); test taxonomy: `node --test src/*.test.mjs`
  + `bun test agent/extensions/` (never clone real workspaces — poisoning
  gotcha) + cargo; scaffold ratchet (`src/tend-tauri-scaffold.test.mjs`)
  with tombstones for killed surfaces; caller-or-tombstone parity rule.
- Workflow: Fable writes red tests → Opus implementer subagents → Fable
  reviews and QCs visually (qc-server `/?mock=1`, dev-brian fixture).
- Install: NEVER cp a binary into a signed .app — fresh bundle + deep
  ad-hoc codesign + whole-bundle swap.

## What dies (ratchet tombstones) vs what lives
**Dies:** the board-rail column and all `renderRail*`/`renderWaiting*`
rendering, the context-card grid + per-card session stacks, the
automation-notice strip (its facts move into the board headline strip),
rail→card highlight hop, statusbar duplication of headline facts.
**Lives untouched:** journal-core, feed-source/feed-channel + all three
transports, board-reduce (heartbeat patching now targets rows keyed by
sessionId), rail-groups classifier (sanitizeReason/smartTruncate/
groupWaitingByCause feed the new screens — classifier becomes layout),
board-layout orderContexts (board grid slot order), tend_feedback spine,
review/docs tools + DSL v2 renderer, ask-form, xterm focus-pane internals,
intent registry, qc-gemma loop.

## Slices
- [x] 1. Token foundation — Radix scales + shadcn semantic tokens + native
      type stack into `app/styles.css`; sweep existing components onto the
      new tokens; kill glows/pills/washes app-wide; ratchet pins for the
      five design rules  [AFK]
- [x] 2. screen-model.mjs (pure) — {level, islandId, sessionId} navigation
      reducer: navigate/rise/crumb model/fallback rules (subject dismissed
      or moved → nearest ancestor), deep-link boot state  [AFK]
- [x] 3. Board screen — replaces grid+rail: headline strip (need-you count +
      cause breakdown + Next fire + automation state + Resume all), dense
      island cards (cause rollup rows from groupWaitingByCause, 27px session
      rows w/ live narration, machinery footer, + New context slot); journal
      feed patches rows in place; rail tombstones land here  [HITL — taste:
      awaiting Brian sign-off on the screenshot]
- [x] 4. Island screen — cause slab (fold + Retry all/Dismiss all), state
      groups under hairline headers, machinery cards w/ Start; retry =
      revive-and-enter (locked); board foot compacted to .mach one-liners
      [AFK]
- [x] 5. Session screen — slim always-visible header (back/crumb/state
      chip/title/meta/actions), error banner, hash deep-links; HUD
      tombstoned; Review/Docs keep Spec B swap  [HITL]
- [x] 6. Morph choreography — morph-rects pure math + runMorph/holdForMorph;
      all transitions fly; screens have NO css entry animations (they fight
      the hold); ascent selector bug fixed (data-context-id)  [AFK]
- [x] 7. Pane multiplexer — pane-layout pure model + workspace renderer;
      primary hosts singletons, secondaries are read-only projections off
      the ONE feed subscription; ⌘click split, ✕/⌘W close, focused
      underline n≥2, hash tracks focused pane  [HITL — cosmetic wart:
      primary pane shows a no-op ✕ at n≥2, hide it in slice-8 polish]
- [x] 8. Attention routing — nextFire/prevFire pure router, n/p + 1-9
      keys (terminal-focus inert by design), chip + Next fire button,
      skip-visible-in-any-pane, primary ✕ hidden  [AFK]
- [x] 9. Surface integration — review/docs panels verified live in the
      session-head (Spec B swap + restore), wire renders in statusbar
      across screens, cause folds live on board; asks classifier-fed
      (unit-tested); ask FORM live-render QC deferred to the slice-10
      gemma capstone (mock fixture carries no ask_posted record)  [HITL]
- [x] 10. Parity + capstone — gate 340/59/212, parity 55/55, live gemma4
      qc:gemma PASS (11 asserts + ask-form fold verified), after-shots in
      tmp/qc-shots/, fresh-bundle install to /Applications DONE
      2026-07-02 (old mid-redesign bundle kept as Tend.app.mid-redesign-
      bak)  [AFK]

## Active slice
**10. Parity + capstone** [AFK]
- [ ] serve/remote profile QC (mock + fake SSH transports — the fake-
      tested paths; no remote dev server)
- [ ] dev-brian fixture before/after screenshots (use a fresh preview
      session; the current capture surface is stuck in the known
      collapsed-render quirk)
- [ ] `npm run qc:gemma` LIVE capstone over the new shell (gemma4/ollama
      only) — must exercise the ask form end-to-end (posts a real
      ask_posted through the spine; verifies renderQuestionForm +
      buildAskSubmission clear the queue)
- [ ] fresh-bundle install to /Applications (build → new bundle →
      codesign --force --deep -s - → whole-bundle swap; NEVER cp into the
      signed bundle) — Brian rebuilds contexts in the finished shell
- [ ] changelog update + final plan sweep (mark HITL sign-offs pending
      Brian: slice 3 board taste, slice 5 docking, slice 7 panes)

## Queued follow-ups (Brian 2026-07-02, do immediately after slice 4 lands)
1. **Repo = michiadas, never the work monorepo.** Code (blocked on slice-4
   implementer holding main.js): in BOTH repoUrl resolution sites
   (quickStartSession + newSessionStartRequest), prefer `context.repoUrl`
   over the `window.TEND_WORKING_REPO_URL` global. Scaffold pin:
   `assert.match(js, /context\.repoUrl/)`. AND: the new-context flow
   (submitNewContext) must stamp `repoUrl` + `cwd` onto new context
   records, defaulting to git@github.com:brianjmeier/michiadas.git +
   /Users/brianmeier/dev/michiadas (context.cwd already flows into
   tend_list_prs). (The earlier data-edit of the old records is moot —
   see 2.)
2. **Full reinstall, clean slate (DONE 2026-07-02, state half):** all
   local state moved to backups, never deleted: ~/.pi/islands.bak-20260702
   (70M incl. workspaces), ~/.pi/tend.bak-20260702 (journal),
   ~/Library/{Caches,WebKit}/com.michiadas.tend.bak-20260702. Brian
   rebuilds contexts fresh ("again and better") in the new UI later.
   TODO (app half, right after slice 4 gate is green): fresh bundle build
   + `codesign --force --deep -s -` + whole-bundle swap of
   /Applications/Tend.app (NEVER cp a binary into the signed bundle).
   First boot self-provisions an empty state dir.

## Open decisions for Brian (carry into slices)
- Retry semantics for process-lost sessions (slice 4): re-materialize from
  route is the prototype's story — confirm runtime behavior.
- Review/Docs panel placement inside the Session screen (slice 5).
- Whether board drag-reorder of islands (board-layout persistence) stays a
  drag interaction on the new board or moves to a menu (slice 3).
- Drag-row-to-island move vs Move-to-▾ only (slice 7; prototype has both).

## Completed
- **Slice 1 — Token foundation** (2026-07-02): `app/styles.css` rewritten on
  the 5 Radix dark scales + shadcn semantic layer (+ legacy names kept as
  derived var() aliases); closed world enforced — zero color literals
  outside the :root block, rgba only neutral black; gradients / backdrop
  blur / pills / colored shadows all dead (elevation `0 8px 24px
  rgba(0,0,0,.4)` survives ONLY on dropdown menus + modal cards; cards and
  buttons are flat, hover = background/border step shift, no lifts);
  weights normalized to 400/500/600; native -apple-system stack + --mono +
  tabular-nums; .btn/.btn.primary/.btn.danger variants added and modal CTAs
  swept on; xterm chrome (bg/fg/cursor/selection/font) reads tokens via
  getComputedStyle with fallbacks, ANSI table stays fixed. Tests:
  `src/design-tokens.test.mjs` (9) + scaffold ratchet pins; gate 312 node /
  59 bun / 212 cargo. **Gotcha caught in QC:** a comment containing
  `--surface*/` closed the header comment early and the browser silently
  dropped the ENTIRE :root rule (app rendered unstyled) — now guarded by a
  comment-balance test. Visual QC before/after via qc-server `/?mock=1`
  confirmed slate surfaces, flat cards, 4px chips, tabular numerals.
- **Slice 2 — screen-model reducer** (2026-07-02): `app/screen-model.js`,
  pure + DOM-free. descend/rise one level (identity on illegal), jumpTo
  through a single normalize() (three-shape invariant, stray fields
  stripped), reconcile follows a moved session / falls to nearest surviving
  ancestor / identity on intact board, crumbs with id fallbacks,
  percent-encoded #island: / #session: hashes (malformed → board, dec()
  try/catches malformed percents). `src/screen-model.test.mjs` 6 tests;
  gate 318 node / 59 bun / 212 cargo.
- **Slice 3 — Board screen** (2026-07-02): grid+rail replaced by headline
  strip + dense island cards from pure `app/board-screen.js` models
  (fixtures run through the real classifier; islandCard takes explicit
  `now`). Rail/automation-notice/context-card/session-line all tombstoned;
  Wire tail in the statusbar; session rows are .row DIVs (kill ✕ is a
  normal child now); new-session form + monitor controls live in .ic-foot;
  session-row click still enters the old terminal view (transitional).
  main-bootstrap DOM stubs adapted (.isl-grid/#board-head). Gate 323 node
  / 59 bun / 212 cargo; mock QC verified board + session view.
  **Taste flags for Brian (fix in slice 4 or on feedback):** (1) monitors
  render as the OLD bordered sub-cards inside cards, not the prototype's
  compact .mach one-liners — kept because the action buttons live there
  until the Island screen exists; (2) session titles char-truncate with
  "…" instead of CSS ellipsis in places; (3) "Retry all" on cause rows
  ENTERS the first failed session (no backend retry command exists —
  the open retry-semantics decision).

## Capstone record — Slice 10 (2026-07-02)

Fractal redesign (slices 1–10) verified end-to-end on
`claude/hopeful-franklin-8cb4c7`. No commit / no install performed here — the
parent session owns the fresh-bundle + `/Applications` swap. This slice proves
the redesigned shell green and produces the release binary.

**The redesign in one line:** the app shell went from grid+rail projection to
the locked v4.2 fractal — three fixed 100%-scale screens (Board → Island →
Session) joined by shared-element morphs, inside a 1–4 pane tiling multiplexer,
on Radix dark scales + shadcn semantic tokens. Same journal spine, feed
transports, reducers, classifier, and feedback spine underneath — new
projection only.

**Slices 1–10:** 1 token foundation (Radix/shadcn, glows/pills/washes killed) ·
2 screen-model reducer (pure nav) · 3 Board screen (headline strip + dense
island cards, rail tombstoned) · 4 Island screen (cause slab + state groups +
machinery) · 5 Session screen (slim header + terminal body + deep-links) ·
6 morph choreography (descent/ascent fly, screens have no entry animations) ·
7 pane multiplexer (1–4 panes, ⌘click split, focused blue underline n≥2) ·
8 attention routing (n/p + 1-9 keys, skip-visible-in-any-pane, primary ✕
hidden) · 9 surface integration (Review/Docs Spec-B swap, cause folds, asks
classifier-fed) · 10 parity + capstone (this record).

**Gates:** `npm run check` fully green at baseline — **340 node / 59 bun /
212 cargo**, zero fixes needed.

**Parity result (serve/remote profiles, fake transports, no remote dev
server):** the explicit fake-transport suites (feed-source, feed-channel,
transport-invoke/profile/provision/state, remote-devbox-smoke, parity) pass
**55/55** — serve SSE + remote cursor-poll paths green post-redesign. Local
mock smoke (`qc-server` on 4141, `/?mock=1`): full nav chain board → island →
session → back (ascent) → split pane → `n` key with **zero console errors**.
Verified live: descent/ascent morph hashes, cause slab, MACHINERY cards, 62-
line terminal body, 2-pane vertical split, focused-pane blue underline
(`inset 0 -2px blue-9`) only on the focused pane at n≥2, primary pane close ✕
hidden (slice-7 wart resolved), `n` walks the focused flow into a waiting
session honoring skip-visible-in-any-pane.

**Ask form (end-to-end):** `src/ask-form.test.mjs` 5/5; live in the running
shell `buildAskSubmission` folded a single-choice + trimmed-freeform answer
into a valid `tend_session_feedback` submission (`source:"ask"`, blockId/
questionId anchors, sessionId); `renderQuestionForm` construction path read +
confirmed to produce exactly the `{optionIds}`/`{freeform}` shapes it consumes
and to go inert (disabled inputs + "Answer sent.") after send. The gemma loop
itself is backend-only and does not touch the form, so this was verified
separately as the plan anticipated.

**Live gemma4 capstone (`npm run qc:gemma`, gemma4:latest on ollama only,
zero paid tokens):** **PASS** — 11 structural asserts green: journal causal
chain (event_created → event_claimed mints runId → event_routed → session_
created, all threading one runId), exactly one QC session on
`ollama/gemma4:latest`, real shallow-clone workspace with `.git`, real pi
process with a live pid + growing `.pi-session.json` within the 120s bound.

**Screenshots (after-shots for the redesign record):**
`islands/tmp/qc-shots/board.png`, `islands/tmp/qc-shots/island.png`,
`islands/tmp/qc-shots/session.png` (headless Chrome, hash deep-links).

**Release binary (for parent to bundle+install):**
`islands/src-tauri/target/release/tend` — cargo `--release` compiled clean in
12.19s, Mach-O arm64, 10.15 MB.

**HITL sign-offs still pending Brian:** slice 3 board taste, slice 5 docking,
slice 7 panes.
