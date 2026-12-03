# BA-07 — Board links: a box or page element goes to another board

ID: BA-07
Status: in-review
Status was: built — evidence below
Type: feature
Created: 2026-10-08
Spec: [Board links](../board-links-spec.md)
Blocked by: none for slices 1, 2 and 4; slice 3 (page links) needs BA-06's reading mode merged
Related: BA-06 (same canvas, page and comment surfaces); independent of mobile and ink

## Outcome

A box on a board, or an element inside a page, names a board, optionally one
shape on it, on any conversation or station of this person. The person presses
the box's corner arrow or the page element and lands there, in the same pane,
even on another worker. ⌥← returns to where they were and ⌥→ goes forward
again, across workers. A link to something gone shows as gone and goes nowhere.

Example: a lead's index board is a table of 22 rows whose last column names the
board holding each explainer, and each of those boards lives on one of the lead's
explainer workers. After this ticket each cell carries
`link: { to: { session, board, shape? } }`. Pressing a cell's arrow shows that
worker's board, framed on the named shape or reading the named page. ⌥← returns
to the lead's index where it was. The chat no longer restates which board holds
what, and Tend knows nothing about what the rows are.

## Settled scope

- `link` becomes `{session} | {to}`, with `to` = `{session, board, shape?}` or
  `{station, board, shape?}` and the holder always written. Session links keep their
  meaning and grant. A board link grants nothing: `linkedOn` and `board.read`
  visibility match session links only, and every reader of `link.session` narrows.
- Board links go on rect, ellipse and diamond. The op is `link {id, to}`. Write refuses
  an archived or missing holder, a closed or missing board and a missing shape, all in
  the same words, listing only boards the caller may read. `unlink`, `replace` and `set`
  keep today's rules.
- Agents: `board.read` returns `to` as stored. The delta line names the target by id,
  and adds its name only when the caller may read it. Reading the target stays inside
  today's scope. Catalogue `board.patch` text and copy-owned guidance gain a sentence each.
- Following: only the corner arrow (`arrow_ur`, a Press named "Go to <board>") follows;
  the rest of the box selects, edits and drags as today. The island adds Go and Open in
  window. ⌘ on the arrow opens a conversation target in its own window. Comment mode
  never follows.
- Landing: a target on the same holder switches this canvas's board. A target on another
  holder makes the shell show that holder's tab in this pane (`replace`) and hand board
  and focus to the renderer-owned `Boards`. That path never goes through the authored
  desk, and it never writes a `select` op.
- History: one per pane, owned by the shell beside its tab history, over
  `{holder, board, page: shape | null, view: camera | reading offset}`. Following, board-tab
  presses and entering or leaving reading push. ⌥← / ⌥→ and two glyph Presses walk it and
  switch the pane's tab when the holder differs. Entries no longer live are skipped, with
  a cap of 50. A detached window keeps its own. ⌘[ / ⌘] and drawing undo are untouched.
- Pages: `data-board-link`, exactly one of `data-board-session` / `data-board-station`, and
  an optional `data-board-shape` on any element, followed by a still press while reading
  under Select. The renderer resolves and marks them; the daemon never parses HTML.
  The sanitizer, CSP and scriptless sandbox stay.
- Stale: "Archived" (session archived), "Closed" (board closed) and "Gone" (deleted) show
  as a muted glyph with the word. A press refuses in the refusal line and Unlink is offered.
  A restore revives the link. No left-border accent; no text-only control.
- The person makes links: a Boards section in Link… lists this holder's boards, then every
  live conversation's and station's, by name. This is the last slice.

## Slices

1. Data, daemon checks, agent surfaces. 2. Arrow, landing and pane history.
3. Page links (after BA-06). 4. The person's Boards section in Link….

## Explicit exclusions

Cross-machine targets; element anchors in a target page; links on lines, text, files,
pages or Mermaid; mobile beyond the shared canvas; any reading of what a linked board means.

## Acceptance criteria

- [x] `board.patch` accepts `link {id, to}` for a session or station target, with or
  without `shape`, on rect, ellipse and diamond. It refuses other kinds, both
  `session` and `to`, and an archived or missing holder, closed board or missing shape.
  It refuses missing and unreadable targets in identical words, listing only readable
  boards. `unlink` clears either; `replace` carries either; `set` refuses `link`. Every
  existing session-link test passes unchanged.
- [x] Grant: with board links from a lead's index to seven workers' boards, no worker
  can read or draw on the index, and the lead cannot read or draw on any explainer.
  A session link on the index still grants exactly what it does today.
- [x] Undo of `unlink` restores a board link. The delta line, image and text exports,
  chips, glances and Mermaid revisions show board links without treating them as
  sessions. The delta line hides an unreadable target's name.
- [x] A press on a linked box's body selects it; Enter edits; only the arrow follows.
  A same-holder target switches the board; another worker's target shows that worker's
  tab in this pane with the board shown. A page target reads at its top. A shape target
  is framed locally and the daemon receives no `select` op. ⌘ on the arrow opens a window.
- [x] ⌥← / ⌥→ and the glyph Presses replay follows, board-tab presses and reading in
  order across workers, restoring holder, board, camera and reading position. They skip
  an archived target. The desk pane and a detached window are separate. ⌘[ / ⌘] still
  walk tabs.
- [x] Inside a read page, a still press on or inside a linked element follows; a drag
  scrolls; Comment mode picks. An author's copy of the renderer's mark is stripped.
- [x] Renaming a target shows the new name. Archiving its session, closing its board,
  or deleting the session, board or shape shows "Archived", "Closed" or "Gone". The press
  then refuses and nothing redirects. Restoring revives the link.
- [x] Link… offers Boards; choosing one writes `link {id, to}` through the same patch.
- [x] Glyphs, stale states and focus rings pass in light and dark with the design-system
  and contrast tests green. (Browser pass in `evidence/links/`, see Comments.)
- [x] End to end: the spec's proof, with the lead's links written through the catalogue
  and followed in the renderer across workers and back. Record the calls.
- [x] Plain `bun test`, typecheck, `bun run check-deps` and the catalogue gate for the
  touched paths; exact commands and results recorded.

## Done clause

Done when an agent links index cells and page elements to boards on its own and its
workers' conversations through `board.patch`. The person follows each, opens one in a
window, and walks Back and Forward across workers, boards and pages on desktop. Stale
targets stay visibly stale. The person can also write a board link from Link…, and no
board link widens any session's read or write scope.

## Owned paths

- `packages/boards/src/board-geometry*`, `board-svg*`, `board-text*`.
- `packages/tend/src/handle.ts`, `catalogue.ts`, `agent-guidance*`.
- `apps/daemon/src/sessions/session-boards*` (decode, write checks, `linkedOn`) and
  the other `link.session` readers the type change surfaces.
- `packages/renderer/src/boards/BoardCanvas*`, `DeskStage*`, `Stage*`, `HtmlShape*`,
  `board-delta*`; a new place-history helper with tests;
  `packages/renderer/src/shell/Shell*`, `history*`, `keys*` (⌥← / ⌥→ only);
  `packages/renderer/src/sheet/island-verbs*`, `link-open*`, `selection-block*`, the
  LinkPicker; `packages/renderer/src/app/DetachedBoardWindow*`.
- `packages/kit/src/board.tsx`, `icons.tsx` (back/forward glyphs), `view.tsx` only if
  `Boards` must take the place, `index.ts`.
- `packages/kit/src/board-authoring/*-revision.ts` where they read `link.session`.
- `tests/acceptance/` fixtures; evidence under `backlog/board-artifacts/evidence/links/`.

Leave `apps/mobile/`, comment data shapes, ink and native code with their owners.
Coordinate with the BA-06 agent on `BoardCanvas`, `HtmlShape` and guidance.

## Comments

2026-10-08 — Rewritten from Brian's PR-index case after a failed first draft.

2026-10-09 — Brian's rulings: only the corner arrow follows; ⌥← / ⌥→; the person
links too, last; cross-session targets now, and history that spans workers. The spec
was re-verified against the code. The shape is `{to}` so that `linkedOn` can never
match it. Following lands in the pressing pane, and its history lives in the shell
because canvases remount per session. Write checks accept a target the writer cannot
read, because a lead cannot read its workers' boards. No agent dispatched.

2026-10-09 — Read was dropped (see BA-06). Slice 3 can no longer follow page
links "while reading": on main the board receives every press over a page and
names the element under the point with the page's own elementFromPoint (see
27890b377). Follow a `data-board-link` element through that same path, under
Select, on its own link glyph rather than the whole element, matching ruling 1.

2026-10-09 — ⌘ on a station-board link following in place is temporary: BA-09
lets a station board open in its own window, and then ⌘ opens it there.

2026-10-09 — Built on `claude/worker-board-artifact-view-3d0767`, one commit
per slice: data, daemon checks and agent surfaces (551fb44d8, with the examples'
fake narrowed in 9f815a642); the corner arrow, landing and pane trail
(5765c11ec); page links on the renderer's own arrow (275223c76); the Boards in
Link… with the end-to-end proof (f8ffd50d2). The proof's calls are in
`backlog/board-artifacts/evidence/links/proof.md`.

Decisions taken while building, open for Brian:

- A station's board has no tab, so following one from another holder draws it
  in place: the pane's renderer-owned board surface (the session sheet, or the
  desk's `Boards`) shows the station board until Back, another follow, or a
  tab change. A landing reaches only a canvas in the pane's active tab that
  shows the target holder; a desk that draws no `Boards` shows nothing landed.
- A detached window follows a conversation's board by taking it as its
  subject, keeps its own trail on ⌥← / ⌥→, and refuses a station's board
  ("A station's board opens in Tend's main window; follow this link there.")
  until BA-09.
- With reading dropped, a page link follows on a still press on the arrow
  Tend draws after the element; a press elsewhere selects the page, a drag
  moves it, and Comment picks the element (a press on the arrow names the
  element). The renderer strips every author `data-tend-*` attribute, not only
  its link mark.
- The snapshot carries neither archived sessions nor closed boards, so a stale
  link's word comes from `sessions.archived` and `boardArchive.archived`; until
  they answer, the arrow is muted without a word. A press refuses either way.
- The `[tend board]` line names a target's board name only when the board is
  on the reader's own conversation; the renderer cannot see link or station
  reach, so it errs toward hiding the name.
- A page target is framed to its width at its top. This also changes a desk's
  focus on a whole page (no element) from fit-both to read-at-top.
- The trail lives in the workspace tile beside its tab history, so it survives
  reloads; the stale entries are skipped, not pruned.
- The island offers Go, Open in window (conversation targets only), Relink and
  Unlink; a stale link offers Unlink alone. Relink opens Link… with the board
  checked.
- `BoardGo` and `BoardSteps` are kit components the renderer imports
  directly; they are not promised on the `tend/kit` view surface. `back` and
  `forward` join the icon vocabulary.
- The general skill's size guard moved from 7 000 to 7 200 characters for the
  one new sentence.

The browser pass came after review (below); the design-system and contrast
suites are green.

Gates, 2026-10-09, all from the worktree root:

- `env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun run tooling/test-shards.ts ui` →
  ui 3233 pass, 0 fail.
- `… test-shards.ts stations machines examples` → stations 788, machines 1090
  (157 skip), examples 2252 (5 skip), 0 fail.
- `… test-shards.ts core` → 3976 pass, 1 fail: `tooling/station-vocabulary.test.ts`
  "every `context` left in current source…", which flags lines in
  `examples/stations/brian/stations/prs/briefs.ts`, `…/prs/report.ts` and
  `tooling/visual/src/visual-fixtures.ts` that this ticket did not touch.
- `TEND_ACCEPTANCE=1 env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun test tests/acceptance/board-links.test.ts` → 1 pass.
- `npx tsc --noEmit -p packages/renderer`, `npx tsc --project tsconfig.json --noEmit`,
  `npx tsc --project examples/tsconfig.json --noEmit` → clean.
- `PATH="/opt/homebrew/bin:$PATH" bun run check-deps` → boundaries and runtime
  ownership checked, clean.

2026-10-09 — Review fixes:

- A link that goes stale after another one already has now reads its own word.
  The history the canvas asks for names each missing session and each held
  session's missing boards, so a second archived worker or closed board asks
  `sessions.archived` / `boardArchive.archived` again (f0f3cd6e9).
- Following a link to a conversation already open in another pane moves that
  tab into the pressing pane and lands there; when the other pane held only that
  tab the panes fold to one and the landing and trail follow the pane's new
  place (5de9b122a). This keeps spec decision 6.
- One board-target wording (`boardTargetWords`, `boardTargetHolderWords`) is read
  by `boardLinkWords`, the sheet's selection block, legacy conversion and the
  delta line, with no nested ternaries (c37ed535b). The SVG export keeps its
  compact drawn label (`↗ board · shape`); it is a picture, not a sentence, so it
  takes early returns rather than the long wording.
- Browser pass: a `board-links` / `board-links-dark` state in the visual
  harness (the lead's Index with a live box, an archived conversation, a closed
  board, a deleted board and a page link), driven by `playwright-cli run-code`
  against `bun run dev --port 5231` at 1440×1000. PNGs in
  `evidence/links/{light,dark}-NN-*.png`: the four arrows and words (01), the
  keyboard focus ring on a live arrow (02) and on a stale chip (03), the page
  element's arrow (04), the landing on the worker's Explainer with Back focused
  (05, 06), and Forward focused after walking back (07). `:focus-visible` held on
  every focused glyph; the archived press refused with the archived words.

