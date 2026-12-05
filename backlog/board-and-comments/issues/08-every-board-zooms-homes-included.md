ID: BOARD-08
Status: needs-triage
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
