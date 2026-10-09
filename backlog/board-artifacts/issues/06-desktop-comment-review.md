# BA-06 — Desktop artifact view for every worker board

ID: BA-06
Status: ready-for-agent
Type: feature
Created: 2026-10-07
Spec: [Desktop artifact working view](../desktop-spec.md)
Blocked by: none; reuse the existing board renderer, HTML shape, element picker and typed comments
Related: BA-01, BA-03, BA-04; independent of BA-02, BA-05 and HW-01

## Outcome

Provide a reusable **Artifact view** on every desktop board, for every worker.
It can be the person's ordinary working surface with an agent: view what the
agent creates, navigate, use existing board operations, comment and iterate.
It is available from the board itself, without requiring an HTML shape or
entering a special review task. “Review page” is an optional way to focus an
HTML item within this board view, not the scope of the feature.

When HTML is focused, it fills the visible board pane width and scrolls
continuously downward at readable scale. Other board content remains
accessible. Typed comments can target ordinary shapes or individual HTML
elements. The agent reads structured targets through the existing SDK,
changes the same board, replies and resolves comments without pictures.

Example: use this view on one worker's diagram board and another worker's
long HTML page. Comment on a native shape in the first and a button below
2,000 px in the second. Each feedback batch reaches its own eligible worker;
updates and replies appear on the same underlying board. Neither worker needs
a particular station, workflow, board name or HTML publishing convention.

This ticket delivers the desktop slice. Mobile and handwriting acceptance
remain separate and do not block starting or closing BA-06.

## Board/content behavior

| Board contents | Required desktop behavior |
| --- | --- |
| Empty | Artifact view is available; existing board controls/SDK can create content on that same board. No dummy HTML wrapper is needed. |
| Native shapes only | Reuse the native board renderer and its existing geometry, navigation, editing/drawing tools and shape comments. No automatic reflow/repacking of saved shapes. |
| One focused HTML item | Read at pane width with one continuous whole-page vertical scroller and correctly attached element comments. Saved shape dimensions do not clip this presentation. |
| Mixed content or several HTML items | All content remains reachable. Explicitly choose/change HTML focus or return to native content within the same board workspace. Never infer a primary item from names, content meaning or worker type. |
| Switching boards or workers | Keep local viewing mode/focus/camera associated with the correct board and viewer; drafts, targets, updates and recipients never leak into another board. |

## Settled desktop scope

- Put the entry at board level and use the shared board surface for every
  worker/session and every board it exposes. Existing station-owned boards
  rendered through the same surface use the same capability and existing
  recipient rules. No station/workflow/provider allowlist or special “artifact
  worker” code path. Do not globally migrate all boards to a new default.
- Artifact view is local presentation of existing board records, not a new
  board/document/shape kind, store, permission mode or artifact SDK namespace.
  Existing native content and deliberate edits retain their ordinary meaning.
- Typed shape/element comments, mouse hover/pick, keyboard input,
  wheel/trackpad navigation, batch Send and threads are the desktop feedback
  path. Existing desktop board operations remain available; this is not a
  read-only review dialog or a second rendering/editing stack.
- Focusing HTML uses the available board pane width, not OS fullscreen. One
  outer vertical scroller carries that page and its pins; no second whole-page
  iframe scrollbar appears. Short HTML fills the surface. Extra blank ink space
  and new drawing-over-HTML behavior are later work.
- Keep the conversation, board switching and other content accessible.
  Composer/thread chrome does not repeatedly change the focused page's width.
  Exit restores previous camera/selection/focus; local view state is per board.
- Reuse draft/send/reply/resolve/reopen, recipient eligibility and retry rules.
  Viewing, picking and typing do not wake an agent; explicit Send does.
- Prefer existing target fields/write verbs. Add only bounded, backward-
  compatible typed source/layout evidence needed here. Preserve board-space
  `at`/`box` and document `element.box` meanings; add no placeholder ink or
  recognizer fields. Preserve original targets/quotes across updates/restart;
  uncertain correspondence is explicitly stale/ambiguous.
- Keep the sanitizer, scriptless sandbox, navigation/network restrictions,
  tokens, light/dark and keyboard/focus behavior. The daemon validates data;
  authored code and the agent own content and requested-change meaning.
- Extend copy-owned board guidance for all workers: publishing content with
  existing board verbs, stable HTML ids where useful, fresh reads, revising
  the same board/shapes, and responding to typed feedback. HTML is supported
  content, not a prerequisite for using the board or this view.

## Explicit exclusions

Mobile entry points/layouts, phone/tablet gestures, touch sheets, safe areas,
mobile keyboards, Pencil, palm rejection, Scribble, native ink overlays,
Swift/Tauri recognition modules, SDK/model installation and device testing.

Handwriting recognition/refinement, Magic/stroke grouping, handwriting
correction/conversion UI, new drawing behavior in the focused HTML projection,
vector/ink-only/mixed comment attachments, ink-target inference and cross-device
handwritten drafts. Existing native-board drawing/editing stays usable.
Desktop completion does not wait for mobile, an iPad or a recognition engine.

## Acceptance criteria

- [ ] Artifact view is discoverable at board level for arbitrary workers and
  all their boards, including an empty board and a native-only board. Existing
  create/edit/select/navigation tools still work on the same board through the
  current SDK; no HTML wrapper, special worker/station or workflow is required.
- [ ] Test two workers with multiple boards, distinct content and the existing
  board ownership/recipient models. Switching boards/workers restores the right
  local view/focus, receives the right live updates and keeps comments/drafts/
  deliveries isolated. Include the standard and detached desktop board hosts.
- [ ] A mixed board with multiple HTML items and native shapes keeps every item
  reachable. Focus can be selected/switched explicitly and exited without
  creating a new board, hiding content permanently or rewriting saved geometry.
- [ ] Focused HTML at least 3,000 CSS px tall is readable at pane width with one
  whole-page vertical scroller. View transitions, pane resize, viewing zoom and
  composer opening do not patch saved `x/y/w/h`, source or drawing revision.
  Intentional ordinary board edits still use the existing write/revision rules.
- [ ] Hover/pick and typed comments work on native shapes and HTML elements.
  HTML Comment mode still permits wheel/trackpad and keyboard navigation;
  scrolling/dragging does not accidentally create a comment or move its shape.
  Test top and beyond-2,000-px targets, iframe offsets and non-unit view scale.
- [ ] Pins/composers have tested coordinate mappings across scroll/reflow,
  delayed image/font layout and resize. Sticky/fixed/nested-scroll HTML targets
  have a proved mapping or explicit unavailable behavior, never a guessed anchor.
- [ ] Removed/replaced shapes, reordered HTML, duplicate/reused ids and selector
  drift retain original sent evidence and visibly flag uncertain attachment.
  Drafts can be retargeted; sent evidence is immutable. Legacy typed comments
  decode/render with their original meaning.
- [ ] Selected nonempty drafts reach the correct eligible session once under
  existing batch/retry rules. Unsent text and added metadata stay absent from
  agent/CLI reads, credentialed streams and derived prompt/delta data. Refusal
  preserves the editable draft and explains the error.
- [ ] End-to-end proofs cover native-shape feedback on one worker's board and
  element feedback on another worker's long HTML page. Recipients read targets
  and text through the catalogue, use fresh board reads/revision checks to patch
  the same boards/shapes, reply and resolve. Unrelated content/human edits
  survive. Record calls; image/export/screenshot/OCR routes are unused for
  interpreting feedback. Distinguish mocks from live-agent evidence.
- [ ] Restart retains sent targets/quotes/replies/resolved/reopened state and
  SDK reads work with no renderer open. Desktop accessibility, light/dark,
  ordinary board operations and HTML sandbox regressions pass. Use behavior-
  first plain `bun test` and relevant type/design/dependency/runtime/catalogue
  gates for the actual changes; record exact commands/results.

## Done clause

Done when Artifact view is a usable desktop working surface on **every board
for arbitrary workers**, including empty/native-only/mixed boards, and both
native-shape and full-width HTML feedback complete **view → work/pick/type →
send → agent read/patch → reply/resolve → reopen** on the correct existing
board. Switching, live updates, truthful targets, privacy and restart must pass
above. A one-off HTML review dialog alone does not meet this done clause.
Mobile/Pencil/handwriting completion is excluded.

## Owned paths and parallel handoff

Read the current [SDK](../../../packages/tend/README.md),
[architecture](../../../docs/architecture.md) and
[board authoring](../../../docs/board-authoring.md) contracts first. Own this
slice in the following paths, adding focused helpers/tests as needed:

- `packages/renderer/src/boards/HtmlShape*`, `BoardCanvas*`, `Stage*`,
  `LazyBoardCanvas*`, `board-preferences*`, `workspace-layout*`,
  `board-comment-layout*`, and new artifact-view helpers/components/tests in
  `packages/renderer/src/boards/`.
- `packages/renderer/src/app/DetachedBoardWindow*` and desktop board host/
  presentation files in `apps/desktop/` as needed. Shared packages cannot
  import application implementations.
- For necessary additive typed-target evidence only:
  `packages/boards/src/board-comments*`, relevant catalogue/client/wire surfaces
  in `packages/tend/src/` and `packages/protocol/src/`,
  `apps/daemon/src/sessions/board-comments*`,
  `apps/daemon/src/boards/draft-privacy*`, and existing persistence/decoder
  boundaries carrying those comments.
- `packages/tend/src/agent-guidance*`, desktop fixtures in `tests/acceptance/`,
  evidence in `backlog/board-artifacts/evidence/desktop/`, and focused updates
  in `backlog/board-artifacts/` and `backlog/README.md`.

Leave `apps/mobile/`, native shell/SDK code, `packages/boards/src/board-ink*`,
renderer `pen*`/`magic*`, the Magic probe, `tooling/verification/native-ink/`,
and unrelated working changes with their owners. Coordinate before concurrent
shared BoardCanvas/comment/guidance edits when mobile integration reaches them.

Reuse the desktop portions of BA-01/03/04 as parts of this generic workspace;
do not close their broader mobile/ink requirements on the desktop result.
No product question blocks starting: solve implementation choices with these
fixtures/defaults, and record any concrete new blocker in the ticket.

## Comments

2026-10-07 — Brian requested a desktop-only ticket to assign to another agent,
excluding the ongoing mobile work. Filed ready-for-agent; no agent dispatched.

2026-10-07 — Brian corrected the initial review-page-only framing: this may be
how every board is used for all workers. The outcome, availability, content
matrix, acceptance, done clause and owned paths now cover a generic desktop
board working view. Focused HTML review is one supported content presentation.

2026-10-07 — Brian admitted `kind: "view"` as a station primitive (TENDY-05,
merged to `codex/tendy-companion` in #532). It does not conflict with this
ticket's "no new shape kind": views live only on station-owned boards, and
worker/session boards this view works on never hold one. `BoardCanvas.tsx`
and the catalogue are shared with the Tendy host; see the hotspot table in
[Tendy projects](../../tendy-companion/projects.md).

2026-10-09 — Brian dropped the Read view ("a hacky feature"). Main's 27890b377
already draws a page as tall as its content at its authored width and gives the
board every press and wheel (WebKit runs no listeners in a scriptless page), so
a long page is read by zooming the board. The page-authoring kit, the strip
report and the guidance from this work remain; the reading view, page bar and
scroll thumb were removed. Re-scope the rest of BA-06 against main before
building.
