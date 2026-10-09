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
