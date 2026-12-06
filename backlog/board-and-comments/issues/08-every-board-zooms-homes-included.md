ID: BOARD-08
Status: done
Landed: 6760802709
Type: feature
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# Every board zooms, Home's included

**Why**: Brian, 4 Dec: "zoom should be a thing everywhere, including home." Remember the rule: everything I can do agents can do.

**What**: Home's board has the same − % + Fit bar and the same camera as a garden's. An agent can set the person's view the same way: zoom, fit, and bring one element into view.

**How**: Home's template (`HOME_TEMPLATE`, `toolkits/board/index.ts:3`) is a plain `Stack` with no `Conversation`, and only `Conversation` holds the canvas and the `Zoom` bar (`apps/app/src/descriptions/parts/conversation/conversation.tsx:249-270`, 676). Lift the canvas out of `Conversation` into the one part every board is drawn in, so no template can leave it out. Add one tool for the view, which the bar's presses also call.

**How it is proved**: Home in the app zooms and fits; the tool moves the view in a test of the part.

## Comments

2026-12-04, Builder (leans taken, each for Brian to overrule):

- **The canvas is guaranteed by the host, not a new part.** Home's template now puts its body in `Conversation("Talk", [...])`, like a garden's. A description that names neither `Conversation` nor `Tendy` is drawn with its root inside a `Conversation` by the host (`onCanvas` in `apps/app/src/descriptions/covered.tsx`), which replaces the lone-Tendy overlay: `apps/app/src/tendy-alone.tsx` and `TENDY_ALONE` are gone. A description that places a `Tendy()` itself and no `Conversation` is left as written.
- **One tool, two doors, one handler.** `boards.view` is a procedure declared with its tool (`board.view`, derived like `settings.change`); the bar's presses and an ask's Show call it as the person, a Tendy calls the tool. The daemon keeps the last view asked per board (`apps/daemon/src/boards/views.ts`) and sends it on the data stream as `views`, far machines' included.
- **The person's own presses move their window at once** and are not shown again when the daemon sends them back; a Tendy's view moves the board when the window hears it. A view for a board not in view is kept until the tabs change, so it shows only if that board is opened next, the rule Show already had.
- **A view is zoom (a percent), fit, or bring (a region).** Steps in and out stay the bar's own ladder; an agent names the size it wants.
- `native/shell/tests/seal/framing.ts` draws Home from its description now; `bun run test:seal` was not run here.

2026-12-04, Fixer (review round one, leans taken, each for Brian to overrule):

- **A view the daemon still holds when a window opens is not shown again.** The window counts the views in the first data it hears as already shown, so a reload never replays an old zoom or fit; only a view asked after the window opened moves the board.
- **The canvas is still drawn by `Conversation`, not lifted out of it.** The canvas lives inside the description's own drawing (it reads the live data, the presses and the selection a Surface hands its parts), so the host cannot draw it around a Surface. For a description that names no `Conversation`, the host now composes one with the kit's own merge (`mergedText`), not a line regex: its `Head` stays above the canvas and every other part goes on it. A `Tendy()` no longer counts as a canvas, and on a canvas it draws nothing, because the canvas already draws that Tendy.
- **Zoom from the bar or `board.view` scales about the top left of the part of the canvas in view**, so the cards at the top left stay in view and Back to 100 % returns to where the board opened.
- **Not changed: a kept camera opening at another window width.** The kept zoom is a share of the column's measure on purpose (the conversation tests pin it: restored on another screen, the same share is shown), so Home kept at 390 opens zoomed in at 1440. Capping it changes every garden's camera; this is Brian's call.
- **Not changed: Home at 390.** The bubble is already capped at the pane's room (`pixelsOf`), so a 400 px dialog at x 298 means the pane itself measured about 720 wide in a 390 window: the overflow is in the shell or the head row, which this branch did not change. It needs a browser repro before a fix.

2026-12-04, Fixer (review round two, leans taken, each for Brian to overrule):

- **The canvas still comes from the host rewriting the description, not from a part lifted out of `Conversation`.** The kit now owns the rewrite: `onCanvas` in `packages/kit/src/presses.ts`, which reads the root's parts through the kit's typed `placedIn`. The root rename it needs stays private in `packages/kit/src/language.ts`. The window works out each board's canvas text once per text, not on every data push.
- **An old view comes along with its garden without moving the board.** A view moves a board only when its garden was already in an earlier push. Views in the first data, and those of a far machine whose listing arrives after the window opened, are counted as shown.
- **A kept camera is pinned to the pane's top left, not its centre.** The kept point is still a share of the 720 px column (the 28 Nov ruling), so after a resize or a move to another screen the column starts at the top left and never floats in the middle of the canvas.
- **For Brian: the kept zoom at another width.** The zoom is still kept as a share of the pane's width, as ruled on 28 Nov. Back to 100 % at 1440 therefore opens Home at about 65 % at 1024, too small to read. Lean: count the share against the column's 720 px only when the pane is narrower than the column (`fitsColumn` capped at 1), so 100 % stays 100 % wherever the column fits. Not built, because it changes the 28 Nov ruling.
- **Not changed: Fit moving the page sideways at 390.** Nothing in the Fit path scrolls the page: the camera is a transform, and focus passes `preventScroll`. The evidence script clicked Fit with Playwright's `click()`, which scrolls the page to bring an off-screen button into view first. The bar sits past 390 px because `html, body, #root` keep `min-w-[720px]` (`apps/app/src/design-system.css`), which is older than this branch.

2026-12-05, Brian (ruling on the kept zoom, supersedes that part of FD-R125 and the 28 Nov share-of-the-width rule):

- **100 % stays 100 %.** A kept zoom counts against the 720 px column only when the pane is narrower than the column (`fitsColumn` in `camera.ts` capped at 1). Wherever the column fits, a board opens at the percent it was kept at, whatever the width; on a narrower pane, as on a phone, it still scales down so the same share of the column shows.

2026-12-05, Builder (built on the ruling, leans taken, each for Brian to overrule):

- **A camera kept under the old rule is read under the new one, with no migration.** The kept zoom was a multiple of the pane's share; it is now the percent itself wherever the column fits. A board kept before this lands may open once at another zoom than it showed (Back to 100 % kept at 1440 under the old rule reads as 100 %, so the common case is unchanged); the next pan or zoom rewrites it.
- **Not changed: the desktop page never measures narrower than 720 px** (`min-w-[720px]` on `html, body, #root`), so in a 390 px browser window the pane still fits the column and the board stays at 100 %. The scale-down for a narrow pane is covered by the camera's tests; it shows in the window only where the page can be that narrow.

2026-12-05, Fixer (review round three, leans taken, each for Brian to overrule):

- **A kept camera now carries the pane's width it was kept at, and the zoom is the percent shown.** On a pane at least as wide as that one (counted up to the 720 px column), it opens at the same percent; on a narrower pane it scales down by the share of the column it loses. So Back to 100 % on a 466 px pane opens at 100 % at 1440 too, Back to 100 % at 1440 still opens near 65 % on that 466 px pane, and a narrow pane reopens at what it showed.
- **Cameras kept before this land are dropped, not misread.** Their across and down were measured from the pane's centre, and they have no width, so they read as nothing kept: every board opens once where a board opens fresh, at 100 % at the top left, and the next pan or zoom keeps a new one. This replaces the "may open once at another zoom" lean above and covers the position side too.
- **Not changed: Fit on a 466 px pane lands at 100 %, and that is right.** The column is drawn at the pane's width less the margins (`columnOf`), so at 100 % it already fits the pane. The words cut at 390 are cut by the window's edge, not the pane's: the pane runs from about 248 to 714 px on a page that never measures under 720 (`min-w-[720px]`). That is the floor below, not Fit.
- **The 720 px floor at 390 is not built here.** It is noted on FRAME-06 (The frame at phone width), which already owns lifting the floor.

2026-12-05, Fixer (review round four, leans taken, each for Brian to overrule):

- **The `Tendy` part is gone from the kit.** Every board is now drawn on a canvas, and the canvas draws the garden's Tendy, so the part could only draw nothing or draw the Tendy twice. `DrawnTendy` and its `Measured` layer go with it; `Corner` and `useBubble` stay for `Conversation`. What the part's description said about the bubble now sits in `Conversation`'s. A saved description that still names `Tendy()` is refused by the kit as an unknown part, as when Legend and Lanes left: no shim strips it, since no shipped template ever placed it.
- **A Tendy's view moves a board when the garden's machine was heard before, not the garden.** A garden a Tendy starts and views in the same push now moves its board. The window still counts as shown the views in its first data and those that arrive with a machine it hears for the first time, such as a far machine's first listing.
- **For Brian, not built: the kept 100 % reopened at 390.** Back to 100 % kept at 1024 opens at about 65 % on a 390 pane, while Fit there lands at 100 %, because the column is drawn at the pane's width (`columnOf`) and the scale-down counts against the fixed 720 px column. Lean: measure the scale-down against the column as drawn on that pane, so a kept 100 % opens at 100 % wherever the column fits, which agrees with Fit. That drops the 5 Dec ruling's "on a narrower pane it still scales down", so it waits for your word.

2026-12-05, landed:

- Subtracted: `apps/app/src/tendy-alone.tsx` and `TENDY_ALONE`, the lone Tendy laid over Home; the kit's `Tendy` part with `DrawnTendy` and its `Measured` layer, since every board's canvas now draws its Tendy; the seal's check that Home's bubble stands below Plots' row of presses, which now sit on the canvas, not in the head.
- Added: Home's template puts its body in `Conversation`, and the kit's `onCanvas` puts any description that names none on a canvas, its `Head` above; one `board.view` tool (procedure `boards.view`) that zooms, fits or brings a region into view, called by the − % + Fit bar and by a Tendy alike, kept per board by the daemon (`apps/daemon/src/boards/views.ts`) and sent as `views` on the data stream; a kept camera carries the pane width it was kept at, so 100 % stays 100 % wherever the 720 px column fits (the 5 Dec ruling).
- Proved: the camera, conversation and board toolkit tests (the tool moves the view, a reload replays no old view, a same-push garden's view moves its board), and on the rebased head check-types, check-deps, `bun run test` (13755 pass, 0 fail), `bun run test:seal` and `bun run test:shell` green. The seal's kit sample named no tone for its Column since BOARD-14, so the kit drawing waited out its limit and the top document missed its watchdog; it names `"plain"` now.
- Still for Brian, not built: the kept 100 % reopened on a 390 pane (round four's last lean).
