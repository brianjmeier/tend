# BA-10 — Pages take input and can run scripts without the network

ID: BA-10
Status: ready-for-agent
Type: feature
Created: 2026-10-09
Spec: [Pages take input and can run scripts without the network](../page-input-spec.md)
Blocked by: none (the page kit is on main since 936b913dd; Brian ruled on the open questions 2026-10-09)
Related: BA-06 (comments on page elements, strip report, guidance), BA-07 (page links followed on press), BA-08 (pages as tall as their content); reverses the input half of 27890b377

## Outcome

On the board, the person drags across a page's text and copies it with ⌘C, and
the wheel or trackpad over any page pans and zooms the whole board as it does
over empty board, in WebKit (the desktop and iPad apps) and Chromium. A still
press selects the page or, under Comment, picks the element. Then pages may
carry inline scripts for interaction, and nothing in a page reaches the network.

Example: an agent writes a page comparing two layouts with a tab toggle. The
person scrolls the board past it with the trackpad without stopping, zooms in,
drags across a sentence and pastes it into the composer, presses the second
tab and sees it switch, switches to Comment and picks the button to say it is
mislabelled. The script's attempt to load a font from a CDN fails, and
`board.patch` told the agent so when it wrote the page.

## Settled scope

- Mechanism (a) of the spec: each page is an opaque-origin frame
  (`sandbox="allow-scripts"`, no other token, no `allow`) whose first script is a
  Tend-owned bridge. The parent never touches the frame's document; the bridge
  places the sanitized html and keeps the parent's synchronous `HtmlFrame`
  mirror current (height, boxes for watched selectors, picks).
- One private `MessagePort` per frame, taken by the bridge before any author
  code; trusted events only; every message decoded and bounded in the parent; a
  second load retires the frame, as the station view frame does.
- The board owns every wheel and pinch over a page. Inside a page a drag selects
  text and a still press is the tool's; a page moves by its edge band. Keys go
  to the board except ⌘C, ⌘A and keys for a focused page editing control.
  Drawing tools draw over pages as today.
- Two slices. Slice 1: the bridge with `script-src` limited to the bridge's
  hash and author scripts still removed. Slice 2: inline author scripts and
  `on…` attributes kept, `<script src>` removed, the new report lines and
  guidance, merged only when the no-network proof passes in WebKit.
- The page policy adds `connect-src`, `frame-src`, `worker-src` and `media-src`
  explicitly; storage throws by origin; the bridge removes `RTCPeerConnection`
  before author scripts; the desktop shell refuses child-frame network loads
  and navigations (accepted as window policy, 2026-10-09).
- Comment targets keep today's `BoardCommentElement` shape and selector rule;
  existing comments decode and pin unchanged.

## Explicit exclusions

Touch and Pencil rules over pages (the mobile ticket's; the bridge forwards
`pointerType`), a page-to-board API for scripts, external libraries or module
scripts, `eval`, persistent page state, a clipboard API for scripts, inner
scrollers taking the wheel, and BA-07's link following itself.

## Acceptance criteria

Each item runs in Playwright WebKit and Chromium through
`tooling/verification/html-shape-board.browser.test.ts`; trackpad momentum and
real pinch are checked by hand in the desktop preview build and recorded.

- [ ] Wheel over a page pans by the same view-box delta as over empty board at
  scales 0.5, 1 and 2; the page never scrolls; ctrl wheel zooms at the point.
- [ ] A drag across page text selects it and ⌘C copies exactly that text; the
  camera, board selection and revision do not change.
- [ ] A still press selects the page; an edge-band drag moves it with one
  revision; a drag inside never moves it.
- [ ] Under Comment a still press picks the element (text and selector in the
  composer), a drag opens no composer, and a pin 2,000 px down follows a reflow.
- [ ] With focus in a page, board keys work and Escape returns focus; with a
  page `input` focused, keys type into it.
- [ ] Drawing tools draw over pages.
- [ ] A forged window message and an untrusted wheel from a page script move
  nothing.
- [ ] Slice 2: a page script's tab toggle works under Select and does not fire
  on a Comment pick.
- [ ] Slice 2 gate: fetch, XHR, WebSocket, EventSource, sendBeacon, image, CSS
  `url()`, font, form submit, `location` assignment, `window.open`, a child
  frame's `RTCPeerConnection` with STUN, and `<script src>` produce zero
  requests at a local HTTP, WebSocket and UDP listener; storage throws; the
  navigation attempt retires the frame and the app stays put.
- [ ] Slice 2: `board.patch` returns each new report line; guidance and
  catalogue tests assert the new paragraph; `HtmlShape` and `page-policy` unit
  tests cover the decoder, bounds and policy. Plain `bun test`, both `tsc`
  gates and `bun run check-deps` pass, with the exact commands recorded.

## Done clause

Done when, in the desktop app's engine, the person can select and copy any
page's text and scroll and zoom the whole board over pages without a stop,
comments still pick page elements, and a page's own script runs with no network,
no persistence and no way out of its frame.

## Owned paths

- `packages/renderer/src/boards/HtmlShape*`, `BoardCanvas*`,
  `board-comment-layout*`, `page-kit*`, and a new `page-bridge*` beside them
- `packages/boards/src/page-policy*`, `apps/daemon/src/sessions/session-boards*`
  (the report only)
- `packages/tend/src/agent-guidance*`, `docs/board-authoring.md`
- `tooling/verification/html-shape-board.browser.test.ts`,
  `tooling/visual/src/visual-fixtures.ts`
- The desktop shell's child-frame navigation policy, accepted as window policy
- This folder and `backlog/README.md`

## Comments

2026-10-09 — Brian ruled 27890b377 the wrong fix: he must select and copy text
in a page and scroll the whole board over pages. He also wants pages able to run
scripts with no network. Filed needs-triage with mechanism (a) recommended over
a shadow root; build after the page kit.

2026-10-09 — Brian's rulings on the open questions: (1) a page moves by its
edge band, after it is selected; no modifier-drag. (2) Keep the 0.4 camera
scale below which a page acts as a plain shape. (3) The desktop shell's block
on child-frame network loads and navigations is accepted as window policy.
(4) No Tend-owned copy control on code blocks; selection and ⌘C are enough.
Status ready-for-agent.

2026-10-09 — Slice 1 built on `claude/worker-board-artifact-view-3d0767`, not
merged: it is blocked in WebKit by an engine finding below.

What it built:

- `page-bridge-script.ts` is the frame's first script, admitted by its hash
  only (`PAGE_BRIDGE_SCRIPT_HASH` in `page-policy.ts`; the desktop shell's and
  the phone page's policies, which a srcdoc frame inherits, carry the same
  hash, and a test recomputes it). It takes the one port posted by the parent
  window, captures the builtins it uses before any page content, sanitizes and
  places the html, sets tokens and marks, draws link arrows and diagrams, and
  reports height, watched boxes, links and diagram sources. It forwards only
  trusted input: wheel (always prevented in the page), a still press (≤ 4 px)
  with its pick under Comment, and keys except ⌘C, ⌘A and keys for a focused
  page field; Escape always goes. Under Comment it stops page handlers.
- `page-bridge.ts` is the parent half: one closed decoder for seven events
  (height, boxes, links, diagrams, wheel, press, key), each bounded in size,
  400 messages a second per frame, refused on any frame that is not
  `sandbox="allow-scripts"` alone. `PageFrames` is the seam that hands the
  port over; tests run the real bridge in a happy-dom window through it.
- `HtmlShape` keeps `HtmlFrame` as the board's synchronous mirror (`locate`,
  `measures`, `pick`, `linkAt`, `links`): a selector is watched the first time
  it is located. A forwarded wheel, press or key is re-dispatched on the frame
  element at the matching board point, so `BoardCanvas` takes it on its own
  wheel, pointer and key paths. A second load retires the frame and shows
  "This page tried to leave the board; it is shown without scripts" until the
  next revision. A press outside a page clears its text selection.
- `BoardCanvas` makes a page live under Select and Comment at camera scale
  ≥ 0.4 (`PAGE_INPUT_SCALE`); a selected live page draws a 10 screen-px edge band
  (`[data-page-edge]`) that presses and moves it (`Press.edge` in `pen.ts`).
  Board hover marks moved into the bridge.

Evidence (`TEND_HTML_SHAPE_BROWSER_PROOF=1 bun test
tooling/verification/html-shape-board.browser.test.ts`):

- Chromium: every step passes — the bridge runs under the desktop shell's
  policy and an author `<script>` does not; storage throws; a pin follows its
  element 2,000 px down; the page fits its content; the wheel over the page
  pans by the same view-box delta as over empty board at scales 1, 0.5 and 2
  and the page never scrolls; ctrl-wheel reaches the board at the pointer; a
  drag selects "Good ideas need room." and ⌘C/⌘V pastes exactly that while the
  camera, board selection and patch count stay put; a still press selects the
  page, a drag inside never moves it, the edge band moves it by one patch;
  under Comment a drag opens no composer and a still press names the
  headline; with focus in the page H and V switch tools and Escape returns
  focus; a page input takes typed keys; a forged parent message and an
  untrusted wheel move nothing; a rectangle draws over the page; below 0.4 a
  press selects and a drag moves the page; Delete removes it.
- WebKit: the policy, pins, fit and wheel-pan steps pass; the run stops at
  ctrl-wheel, whose forwarded point is 238 px off.

Finding: WebKit maps pointer coordinates into an iframe inside an SVG
`foreignObject` without the SVG's own transforms — the root `viewBox` and any
`transform` on an ancestor `<g>`, as attribute or CSS. CSS transforms on HTML
elements (outside the SVG, on the `<svg>` element itself, or inside the
`foreignObject`) are honoured. A standalone probe (iframe at foreignObject
(100,150) under `viewBox="0 100 800 400"`, click at (200,120)) reads
clientY −30 in WebKit and 70 in Chromium. On the board this means that once
the camera is not the identity, a drag in a page selects the wrong text (none,
in the probe after a 100 px pan), and a still press, a pick or a page control
lands where the page was before the camera moved. With the frame live this is
worse in the desktop app than today's pointer-less frame, so slice 1 must not
merge as is. Choices for Brian:

1. Move the board camera from the SVG `viewBox` to a CSS transform on the
   `<svg>` element (identity `viewBox`, `overflow: visible`). A probe with that
   shape maps correctly in both engines; z-order stays as drawn. Cost: the
   camera plumbing in `BoardCanvas` and about 55 test assertions that read the
   `viewBox`.
2. Draw live pages in an HTML layer above the board's SVG, positioned by a CSS
   transform. Smaller change, but shapes drawn over a page sit under it while
   it is live.
3. Keep WebKit pages pointer-less (today's behaviour) — no text selection on
   the desktop app.

2026-10-09 — Brian picked option 1. The board camera is now one CSS
transform on the drawing ([ADR](../../../docs/adr/2026-10-09-board-camera-is-a-css-transform.md)),
on top of the performance session's 128336725 (off-screen pages hidden,
zoomed-out stand-ins) and 51a0e9af7 (gesture-time transform, settle).
Pages that are stand-ins or hidden take no input. Which pages are live, and
which take input, follows the resting camera.

Proof: `tooling/verification/html-shape-board.browser.test.ts` passes in
WebKit and in Chromium. At scales 0.5, 1 and 2, after a wheel pan over the
page, it checks four things: a drag selects the headline, ⌘C/⌘V pastes it
exactly, the camera, selection and patch count do not move, and a Comment
press names the headline. It also checks that ctrl-wheel reaches the board
at the pointer and that the board point under the pointer stays put, and
that the edge band moves the page by one patch. Below 0.4 the page is a
plain shape. Keys, forgery, drawing over the page, pins after a reflow and
the app-policy probe all pass.

WebKit per frame on `html-pages-many` (1440×900 @2x, headed, fresh browser
per level, frame gap p95 / max): plain ≤ 19 / 36 ms everywhere. With CSS
filters, pan stays at 18 ms p95 at every level and fit is 21 ms; the max is
231 ms at 34% and 137 ms at 100%, both cold tiles in the first frames of the
first pan. The 51a0e9af7 baseline for the 34% filtered pan was 233 / 822 ms.
Streaming revisions run 31–42 ms p95. Main-thread render ≤ 5 ms p95.

2026-10-09 — Review fixes on the camera branch, with the cold-tile finding.

- A page takes input only for a fine pointer: on a touch board (`companion`)
  or after a finger or pen press, it stays a plain shape until the mobile
  ticket sets touch rules. It also takes no input while space is held.
- Each revision of a page is a fresh document in a fresh frame. The drawn
  frame stays until the new one reports its height. A frame that loads again
  (React moved it) gets the bridge again, provided its document answers with
  the nonce the board wrote into its shell. A document that does not answer
  within `PAGE_READY_MS` navigated away, and the page says so. A page the
  bridge cannot place says "This page could not be drawn", with the reason.
- A WebKit pinch reaches the board as the ctrl-wheel of the same ratio, at
  the pointer. Wheel lines and pages turn into pixels in one place
  (`board-wheel.ts`), for the board and for pages.
- A double click under Comment picks once. The board's mirror of a page
  keeps the newest selectors it was asked for and drops the oldest past
  `PAGE_WATCH_MAX`.
- The bridge captures every builtin it uses, string and array methods
  included, and writes lists through `defineProperty`. A page script cannot
  bend picks, boxes or words.
- The first pan's cold frames (up to about 240 ms with CSS filters) are
  WebKit drawing filtered content the first time it crosses the window edge.
  `backlog/board-artifacts/evidence/board-camera-perf/static-probe.mjs`
  reproduces them on a static page with no Tend code. Clipping, native
  scrolling and accelerated animation do not change them, and only showing
  the strip at rest warms it. The full matrix and the scripts are in the same
  folder.

Slice 2 gate, added: the no-network proof also shows that the Tauri IPC is
unreachable from the opaque frame — no `__TAURI_INTERNALS__`, and no Tauri
`WKUserScript` injected into the subframe.

2026-10-09 — Brian accepted the one cold first frame (141–242 ms, the first
time filtered page content crosses the window's bottom edge, once per board
session) as a WebKit limit: a static probe with no Tend code shows the same
116–151 ms, and no invisible warm-up removes it (evidence in
backlog/board-artifacts/evidence/board-camera-perf/). Every other frame is
under 100 ms. The trackpad pinch hand check runs in a desktop preview build
after slice 1 lands.
