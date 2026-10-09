# Pages take input and can run scripts without the network

Created: 2026-10-09
State: proposed; [BA-10](issues/10-page-input.md) is needs-triage until Brian reads it

Brian's ruling (2026-10-09): main's 27890b377 is the wrong fix. On the board he
must be able to select and copy a page's text **and** scroll the whole board with
the wheel or trackpad over pages. Pages may also run scripts, as long as they
have no network. Spec now; build after the page kit (`page-kit.ts`, on this
branch, not yet on main) lands.

## What the code does today

- `HtmlShape.tsx` draws each page as `<iframe sandbox="allow-same-origin"
  srcDoc={HTML_SHELL}>` inside a `foreignObject`. The parent reaches into
  `contentDocument` for everything: it fills the sanitized html
  (`placeHtmlDocument`), sets theme tokens, marks hover and picked elements,
  measures height (`watchHeight`), finds the element under a point
  (`elementAt` = the page's `elementFromPoint`) and boxes for comment pins
  (`locate`). The `builtin`/`invoke` helpers exist because the parent runs code
  against an authored DOM.
- 27890b377 gave the frame `pointer-events-none`. Its finding stands: in WebKit,
  a sandboxed frame without `allow-scripts` runs no event listener on its
  document, not even one the parent attached, so every wheel and press over a
  page died inside it. Chromium runs them, so the harness never showed it. With
  no pointer, the board gets every wheel and press, a press selects the page,
  and the Comment tool picks through the page's `elementFromPoint`. The cost is
  Brian's complaint: no text can be selected or copied.
- `page-policy.ts` holds the CSP (`default-src 'none'; style-src 'unsafe-inline';
  img-src data:; font-src data:; form-action 'none'; base-uri 'none'`), the
  removed elements (`script`, `iframe`, `object`, `meta`, `link`, SMIL …) and the
  navigating attributes. `board.patch` reports removals from the same lists
  (`pageRemovalsOf`, "pages run no scripts").
- Station views already run authored code in an opaque-origin frame:
  `RegionView.tsx` uses `sandbox="allow-scripts"`, hands the frame a private
  `MessagePort` (`isolated-view-bridge.ts`), decodes every message with a
  bounded decoder, and retires the frame when it loads a second time ("navigated
  away from its trusted frame").
- `BoardCanvas.tsx` pans and zooms on the sheet's `wheel` listener
  (`wheelCamera`, ctrl/⌘ = zoom) and takes board keys on a window `keydown`
  listener, skipping editable targets.

## The two mechanisms

**(a) An isolated frame with a Tend bridge.** The frame keeps its own document,
with `sandbox="allow-scripts"` and no `allow-same-origin`, so its origin is opaque.
Its first script is a small bridge Tend owns. The bridge takes a private port
from the parent, forwards wheel, pinch, presses and board keys, leaves text
selection and copy to the engine, and reports heights, element boxes and picks.
Author scripts are a second, later step that adds nothing new to the frame.

**(b) A shadow root on the board, no frame.** The sanitized html goes into a
shadow root inside the `foreignObject`, in the app's own document. Events reach
the board natively, text selection is native, and picks and boxes are
synchronous.

| | (a) isolated frame + bridge | (b) shadow root |
| --- | --- | --- |
| Wheel/pinch over a page in WebKit | Bridge forwards; listeners run because scripts are allowed | Native: events are in the app document |
| Select and copy text | Native, inside the frame | Native |
| Comment picks and pin boxes | Bridge reports picks with the press and pushes boxes for watched selectors | Synchronous in the app document |
| Author scripts | Yes: same frame, add `'unsafe-inline'` to `script-src` | Never: a script would run as the app, with the daemon connection |
| Network boundary | Per-page CSP, opaque origin, no storage, sandbox flags | Only the sanitizer and the app's own CSP, which must allow the daemon |
| Style containment | Complete: own document | Partial: inherited properties, `position: fixed`, `@font-face` and `@keyframes` names reach the app |
| What changes | `HtmlShape` moves its DOM work into the bridge behind the same `HtmlFrame` interface | `HtmlShape` replaced; a frame is still needed later for scripts |

**Recommendation: (a).** One bridge serves input, comments and author scripts;
(b) solves input today and forces a second mechanism the day pages run scripts,
and its only boundary against the network is a sanitizer that must be perfect
in the app's own origin. (a) also reuses a shape the codebase already has: the
station view frame and its port.

## Decisions (the recommendation, then the alternative not taken)

1. **Pages render in an opaque-origin frame.** `sandbox="allow-scripts"` and
   nothing else: no `allow-same-origin` (with scripts it would let a page lift
   its own sandbox), no `allow-top-navigation*`, `allow-popups`, `allow-forms`,
   `allow-modals`, `allow-downloads`, `allow-pointer-lock`; no `allow` attribute,
   so no clipboard API, fullscreen, camera or geolocation. `referrerpolicy="no-referrer"`.
   Alternative: keep `allow-same-origin` and add listeners from the parent; that
   is what WebKit refuses to run.
2. **The parent never touches the page's document; the bridge does.** Every
   operation `HtmlShape` does today through `contentDocument` moves into the
   bridge: placing the sanitized html, tokens, hover and picked marks, height,
   element boxes, Mermaid placement. The parent keeps `HtmlFrame` as a
   synchronous mirror the bridge keeps current: height, a box for each selector
   the parent asked it to watch (open comments and drafts), and the last pick.
   `BoardCanvas`, `board-comment-layout.ts` and `elementBoxIn` keep their
   interface. Alternative: make `locate` asynchronous; it would ripple through
   pin layout for no gain.
3. **One private port, decoded and bounded, trusted events only.** The bridge is
   the frame's first script. The parent posts it a `MessageChannel` port on the
   frame's first load; the bridge's `message` listener is registered first, takes
   the port and stops propagation, so an author script never sees it. The bridge
   captures the builtins it uses before author code runs and forwards only
   `isTrusted` events. The parent decodes each message with a closed decoder in
   the style of `decodeViewAction`, bounds sizes and rates, ignores messages on
   `window`, and acts only within the message's typed effect: pan or zoom the
   camera, set a height (≤ `HTML_PAGE_MAX_PX`), report a press, pick or box.
   A second load retires the frame as `RegionView` does, and the page is drawn
   with the words "This page tried to leave the board; it is shown without
   scripts" until its next revision.
   Alternative: listen on `window` messages filtered by `event.source`; an
   author script in the same frame could forge them.
4. **The board owns the wheel over a page, always.** The bridge listens for
   `wheel` (non-passive) at window capture, calls `preventDefault`, and forwards
   `deltaX`, `deltaY`, `deltaMode`, ctrl/⌘ and the page-local point. The parent
   feeds it into the same coalescing path as the sheet's own `wheel` listener,
   so the camera moves exactly as it would over empty board, at any scale.
   Pinch reaches the board in whichever form the board already takes as zoom
   (ctrl/⌘ wheel; in WebKit also `gesturestart`/`gesturechange`, forwarded as a
   scale at the point). Inner scrollers in a page do not scroll by wheel; the
   kit's `pre` wraps instead of scrolling. Alternative: let an inner scroller
   take the wheel until it hits its end; a pan would then stop in the middle of
   the board.
5. **Inside a page, a drag is text and a still press is the tool's.** The
   engine owns text selection: a press that moves past 4 px is a text selection
   and the board does nothing with it. A press released within 4 px is reported
   to the board with the element under it, and the board applies the tool
   (below). Alternative: a modifier to select text; Brian asked for selection as
   it works on any page.
6. **A page moves by its edge.** The board draws a 10 screen-px band outside
   each page's box that behaves as a shape body: press selects, drag moves,
   with the move cursor; the existing resize handles, arrow-key nudge and
   marquee selection still apply. When the page is drawn smaller than it can
   be read (camera scale below 0.4), the whole page behaves as a shape body and
   text cannot be selected. Alternative: a modifier-drag inside the page (⌥);
   nothing on the page says so.
7. **Keys go to the board unless the page has an editing control focused.** A
   press inside a page focuses its frame. The bridge forwards every trusted
   `keydown` to the board's command path, except ⌘C (copies the page's text
   selection natively), ⌘A (selects the page's text) and keys while an `input`,
   `textarea`, `select` or `[contenteditable]` inside the page has focus.
   Escape always goes to the board, which clears the page's text selection and
   takes focus back. Alternative: the page keeps all keys while focused; board
   shortcuts would stop working after any press on a page.
8. **One text selection at a time.** A press anywhere outside a page clears
   that page's text selection (the parent tells the bridge). Copying shapes is
   the board's only when focus is on the board.
9. **Pages may run inline scripts, in a second slice.** Slice 1 ships the bridge
   with `script-src 'sha256-<bridge>'` and the sanitizer still removing author
   scripts and `on…` attributes, so whatever the sanitizer misses cannot run.
   Slice 2 changes the policy to `script-src 'unsafe-inline'`, keeps inline
   `<script>` and `on…`, and removes `<script src>`. Slice 2 merges only when the
   no-network proof below passes in WebKit. Alternative: one slice; a gap in the
   network proof would then hold up text selection.
10. **No network, enforced in layers.** The policy becomes
    `default-src 'none'; script-src <as above>; style-src 'unsafe-inline';
    img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none';
    frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'`,
    first in `<head>`, and the srcdoc frame inherits the app's policy as well.
    The opaque origin makes `localStorage`, `sessionStorage`, `indexedDB` and
    cookies throw. CSP does not cover a frame navigating itself or WebRTC ICE:
    navigation is caught by decision 3 after the request leaves, so the desktop
    shell also refuses network navigations of any child frame and blocks
    child-frame network loads (WebKit content rules); before author scripts run,
    the bridge removes `RTCPeerConnection` and its aliases. The proof below,
    not this list, is the gate. Alternative: trust CSP alone; it leaves the two
    gaps above.
11. **What a page script may do.** Change its own document, keep state in
    memory for the life of the page, answer the person's presses and keys
    (tabs, toggles, sorting a table, a small simulation, a static prototype),
    use timers and `requestAnimationFrame`. It may not reach the network, keep
    anything across a reload or revision, navigate itself or the app, open
    windows, dialogs or downloads, use the clipboard API, or talk to the board:
    the port belongs to the bridge. Every revision of a page rebuilds its
    document, so state starts fresh; the previous document stays drawn until the
    new one reports its height.
12. **Comment targets are unchanged.** A pick is the element under a still
    press under Comment, computed by the bridge with today's `elementTarget`
    (stable id, else an `nth-of-type` path) and its box; the board stores the
    same `BoardCommentElement`. Pins follow the boxes the bridge pushes for
    watched selectors on every layout change. Under Comment the bridge stops
    trusted `pointerdown`/`click` at window capture, so a pick never fires an
    author handler.

## Interaction rules over a page

| Input | Select tool | Comment tool | Any drawing tool (pen, shapes, text, eraser) |
| --- | --- | --- | --- |
| Wheel / two-finger trackpad | Pans the board | Pans the board | Pans the board (the frame takes no pointer) |
| ctrl/⌘ wheel, trackpad pinch | Zooms the board at the point | Zooms the board at the point | Zooms the board at the point |
| Still press on text or a plain element | Selects the page shape; clears any text selection | Picks the element; opens the composer | Draws as over any shape |
| Still press on a page control (`button`, `input`, `select`, `textarea`, `label`, `summary`, `[role=button]`, `[tabindex]`) | Runs the page's own behavior; does not select the shape | Picks the control; its handler does not run | Draws |
| Still press on `[data-board-link]` | Follows the link per BA-07 | Picks the element | Draws |
| Drag inside the page | Selects text | Selects text; no comment is created | Draws |
| Double / triple click | Selects a word / paragraph | Picks once | Draws |
| Press or drag on the edge band | Selects / moves the page | Opens a comment on the page as a whole | Draws |
| Hover | I-beam over text, pointer over controls | Outlines the element under the pointer | Tool cursor |
| ⌘C | Copies the page's selected text | Copies the page's selected text | Board's |
| ⌘A | Selects all text in the focused page | Same | Board's |
| Escape | Clears the text selection, focus back to the board | Closes the composer, then as Select | Board's |
| Other keys | Board commands, unless a page editing control is focused | Same | Board's |

Touch and Pencil keep the mobile ticket's rules; the bridge forwards
`pointerType` so the board can apply them.

## What `board.patch` reports and guidance says

Slice 1 changes no report. Slice 2 changes `page-policy.ts`:

- `script` leaves `PAGE_REMOVED_ELEMENTS`; the `on…` line goes.
- New lines, read with the same regex style (a report, never the enforcement):
  - `1 external script removed; put the code inline` for `<script src>`.
  - `this page's script uses fetch; pages have no network, so it will fail; put
    the data in the page` for `fetch(`, `XMLHttpRequest`, `WebSocket`,
    `EventSource`, `sendBeacon`, `RTCPeerConnection`, `import(`.
  - `this page's script uses localStorage; nothing is kept after the page
    reloads` for `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`.
  - `this page's script opens windows or navigates; pages stay on the board` for
    `window.open`, `location.` assignments, `top.`, `parent.`.

Guidance in `packages/tend/src/agent-guidance.ts` replaces "A page is static,
and board.patch answers which of its scripts, links or remote images were
removed; fix those." with:

> A page may run inline scripts for interaction: tabs, toggles, sorting, a
> small simulation, a clickable prototype. It has no network, keeps nothing
> after it reloads, and cannot open windows or leave the board, so put its data
> in the page. board.patch answers which parts will not work; fix those.

`docs/board-authoring.md` gains the same rules and the interaction table's
Select row in plain words. Until slice 2 ships, guidance is unchanged.

## Acceptance (each in WebKit and Chromium through the browser proof)

The proof extends `tooling/verification/html-shape-board.browser.test.ts`
(Playwright `webkit` and `chromium`, the dev server, the `html-comments-fresh`
fixture). Trackpad momentum and real pinch cannot be synthesized; they are
checked by hand in the desktop preview build and recorded.

1. Wheel over a page pans by exactly the same view-box delta as over empty
   board, at scales 0.5, 1 and 2; the page's own `scrollTop` stays 0.
2. ctrl wheel over a page zooms at the point as over empty board.
3. A drag across the page's headline selects its text; ⌘C puts exactly that
   text on the clipboard; the camera, the board selection and the board
   revision are unchanged.
4. A still press inside the page selects the page shape; a drag on its edge
   band moves it and writes one revision; a drag inside never moves it.
5. Under Comment, a still press on the headline opens the composer with the
   headline's text and selector; a drag selects text and opens no composer; a
   pin on an element 2,000 px down follows it after a reflow.
6. With focus in a page, V and C switch tools, Delete removes the selected
   page shape, and Escape returns focus to the board; with a page `input`
   focused, the same keys type into it.
7. Pen, shape and eraser tools draw over a page as over any shape.
8. A forged message posted to the parent window from the page, and a synthetic
   (untrusted) wheel dispatched by a page script, move nothing.
9. Slice 2: a page script toggles a tab on press and the toggle works; it does
   nothing on a Comment pick.
10. Slice 2, the network gate: a page script attempts `fetch`, XHR, WebSocket,
    EventSource, `sendBeacon`, an image, a CSS `url()`, a font, a form submit,
    `location` assignment, `window.open`, an `about:blank` child frame's
    `RTCPeerConnection` with a STUN server, and a `<script src>`; a local HTTP,
    WebSocket and UDP listener records zero requests; storage calls throw; the
    frame is retired after the navigation attempt and the app is not navigated.
11. `board.patch` returns the slice 2 report lines for a page with each case;
    guidance tests assert the new paragraph.

## Open questions for Brian

1. The edge band (decision 6) as the way to move a page, or a modifier-drag
   inside it?
2. The 0.4 scale below which a page is a plain shape body, or no threshold?
3. The desktop shell's child-frame network block (decision 10) touches native
   navigation policy; the AGENTS contract keeps Tauri to window, attachment,
   settings and daemon lifecycle. Accept it as window policy, or ship scripts
   only on what the WebKit proof shows the engine already blocks?
4. Page scripts get no clipboard API. Should the page kit offer a Tend-owned
   "copy" control on code blocks through the bridge instead?
