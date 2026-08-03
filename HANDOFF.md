# Tend handoff — 2026-07-31 (night)

## NEWEST DIRECTION (2026-08-02): fresh canvas, then the five verbs (`claude/fresh-canvas`)

Brian re-founded the architecture after ticket 19 proved the view library and
one long alignment conversation stripped every abstraction he didn't mean.
**The law is `docs/five-verbs.md`** — five verbs, one SDK for humans and
agents, framework-calls-you, shadcn components, plain async, Tend interprets
nothing. Before the rebuild, a **demolition pass** ("no harm, we always have
git"): delete remote homes, companions, the shared board, intake, and the
authoring layer the verbs replace — map at `.scratch/fresh-canvas/map.md`,
tickets 01–06, strictly sequential, green after every slice. Checkpoint:
`claude/two-props-daily-driver` frozen at `da96f33b` (= the installed 0.1.7,
which keeps daily-driving untouched; no installs during demolition). The
rebuild itself starts in a **fresh session** from the law doc + clean tree.
Everything below this line is the previous arc, kept for archaeology.

## NEW DIRECTION: two value props, prop 1 first (`claude/two-props-daily-driver`)

Brian named Tend's two value propositions — (1) **a UI for workflows** (pieces
on contexts, sessions moving through them, everything visible / takeable /
persistent), (2) **agent↔human visual communication** (the board) — and set the
course: say both everywhere (README, code, landing), **prioritize 1** so he can
start using Tend daily, defer 2 behind a settings flag. The canvas work is
frozen as a checkpoint: `claude/shared-canvas-poc` stays at `045cbd4f`; all new
work lands on `claude/two-props-daily-driver` (branched from it, never pushed).

The whole effort is charted as a **wayfinder map with local tickets** (Brian's
instruction): `.scratch/two-props-daily-driver/map.md` + `issues/01-11`.
01–03 are the resolved decisions; 04–11 are the execution slices (messaging,
landing restructure, session revival, contexts-dir hazard, board flag, upgrade
handshake, watcher durability, ad-hoc starter + types). Tracker + skills config
under `docs/agents/` (`/wayfinder` + setup installed to `~/.claude/skills/`).

**04 "Say it" is done (`c27e30e4`).** One framing now runs through the README
(the "intentionally empty" claim is gone), `CONTEXT.md`, `core-direction.md`,
`AGENTS.md`, six code strings, and the Context Builder's opening line: *Tend is
a UI for the workflows its user writes — contexts hold the sessions they
control, sessions move between them — and it is the surface where those
sessions' agents and the person watching them see each other. Tend renders the
workflow; it never defines one.* Gates 814 bun / 97 cargo / 0 fail.

**05 "Landing restructure" is done (`670b4d47`).** The page opens *You write the
workflow. Tend gives it a screen.* and spends its first two sections on the
first proposition — contexts hold the sessions, a session moves between them
(shown for the first time anywhere on the page), you take the keys and hand them
back, and the daemon outlives the laptop without running anything off-canvas.
The agents' half keeps every bit of its craft and follows, as `03 · The other
half` and `04 · The board`. Three false claims died with it: the `tend status`
CLI nobody wrote, boards linking live sessions, and Pi-inside-Zellij as a
requirement. Gates 814 bun / 8 site / 0 fail, types clean; QC captures in
`docs/ui-audit-20260801-landing-two-props/`.

**06 "Session revival" is done (`12835303`).** A session's record now keeps the
launch it was created from — captured *before* the capability variable is
applied, because that credential is minted per start — and a **Revive** button
on a stopped card starts the same session again: same id, same attachment, so
every window, artifact and board pointing at it still does. A revive writes
nothing to the registry. The Zellij corpse is cleared first through a new
optional transport verb `remove` (`zellij delete-session`, ssh-aware,
best-effort), and that turned out to be load-bearing rather than hygiene:
verified against zellij 0.44.3, attaching over a corpse **exits 0, resurrects
the serialized layout with the pane suspended, and never runs the program**.
`POST /v1/sessions/revive` has its row in the `uds.rs` allowlist with a fixture.
Two things accepted: old daemons cannot read new registries (the record schema
refuses excess properties), and the legacy launch-less records never become
revivable — the card requires `lifecycle === "missing" && revivable` so it never
offers a promise Tend cannot keep. Gates 835 bun / 97 cargo / 0 fail, types
clean, sidecar + build clean.

**Owed at the next install round: the live revive smoke.** 06 was code and tests
only. Reboot or `pkill -9 zellij`, press Revive on a stopped card in the
installed app, and take the session over — the one thing no fake transport can
prove. Remember the stale-daemon ritual (TERM the old daemon first).

**07 "Contexts-dir hazard" is done (`051174be`).** Context discovery now skips
directories starting with `.` or containing `.bak` (case-insensitive) before it
ever looks into them, so a backup kept inside `~/.config/tend/contexts/` stops
duplicating every id at once and taking every context down with
`duplicate-context-id`. One filter in `runtime.ts`'s `listDirectories`, three
tests; duplicate-id handling untouched, and a name like `workers-backup` is
still a context someone meant. Gates 838 bun / 0 fail, types clean.

**08 "Board flag" is done (`b74cf156`), and 14 reversed its default — read this
paragraph with the board off.** Prop 2 sits behind `boardEnabled` in
`settings.json`. A file that omits the key has no board (serde
`skip_serializing_if` writes the key only for someone who turned it *on*), so an
older build still reads what this one wrote. The renderer gates at one seam:
with the board off, the board artifact is not among the things a session has
written, so the card chip, the window column, its tab and the auto-reveal go
quiet together — and the region chip, its call and any open board surface with
them — while `tend_render_artifact` artifacts keep flowing. The pi extension asks
the same file at load and never registers `board_update` or `board_look`. Intake,
presentation strips, statuses and the daemon routes are untouched. Gates 847 bun
/ 101 cargo / 0 fail, types clean, sidecar + build clean.

**09 "Painless upgrades" is done (`6a2cd29c`, `9982c217`).** The probe stopped
decoding the daemon's build id without ever looking at it. `SocketProbe` now
carries a verdict — the shell reads its own build out of the same
`TEND_BUILD_ID` the daemon stamps (`wire_vocabulary::tend_build_id`, pinned to
`CARGO_PKG_VERSION`, which `wire-contracts.test.ts` already pins to
`tauri.conf.json`) — and a daemon of another build, or one too old to name one,
is **replaced**: read `${socket}.lock`, refuse anything that is not exactly this
user's lock, TERM the pid, escalate to KILL, spawn. The socket is the verdict,
never the process table: a daemon that keeps answering is adopted exactly as
before, and a replace is attempted **once** per mismatch (a flag beside
`last_spawn_attempt`, cleared only by a join against a matching build) because a
kill loop is worse than an outdated daemon. Homes are joined skew and all —
their daemon is on someone else's box and its fix is Set up again. On the
TypeScript side, TERM now interrupts the main fiber instead of ending the
process, so the scope finalizers run and the socket and pid lock actually go
away; before this, TERM exited 143 and left both behind. Renderer: zero changes,
as specified — `LOCAL_BUILD_SKEW_ISSUE` was already written for this. Gates 849
bun / 110 cargo / 0 fail, types clean, sidecar + build clean.

**The install round happened (2026-08-01 ~01:45, SEVENTH install, `0.1.1`).**
The version moved first (`2da78524` — the bump is load-bearing: same-version
builds are indistinguishable to the handshake), then the bundle went in with
**no manual daemon handling for the first time ever**:

1. **09's auto-retire: VERIFIED LIVE.** Old daemon `64080efb…` (`0.1.0`, pid
   98442) was left running on purpose; the new shell probed, read the mismatch,
   retired it (TERM → finalizers → socket+lock unlinked) and spawned its own —
   `6100eecc-6da4-4dc7-b49e-c613b783c6ff`, `0.1.1`, pid 41779, lock rewritten.
   No `pkill` anywhere. The ritual line in every earlier install entry is now
   history; the one remaining step is quitting the old *app* first.
2. **06's revive smoke: PASSED LIVE, end to end.** A fresh worker session
   (created via `start-worker`, so its record carries the launch) had its
   Zellij session killed → card went `missing` + `revivable`; the corpse read
   `EXITED - attach to resurrect`; `POST /v1/sessions/revive` → 200 → `alive`,
   same id, same attachment — and the Zellij session is genuinely *running*,
   not a suspended resurrection. The two legacy dead records correctly show no
   revivable flag. (The API path was driven directly; the card button itself is
   unit-tested — press it at the next real reboot for the full GUI loop.)
3. **08's flip-check: plumbing verified, glance owed — and 14 inverted it.**
   `boardEnabled: false` survived an app relaunch intact (nothing strips it on
   load) with the daemon healthy; settings were then restored to what was then
   the default, board on. Since 14 the default is **off**, so the owed glance
   runs the other way: a fresh build should show no chips, no board column and
   no board tools until the Settings checkbox **Shared board (experimental)** is
   ticked. The visual half still rests on unit tests until someone looks.

**Gotcha recorded on the way:** Tend's Zellij universe is private —
`ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>` (`src/zellij.ts:41`). A bare
`zellij` command in a terminal addresses the DEFAULT namespace and will swear a
tend session does not exist; export the socket dir before touching Tend's
sessions from a shell.

**10 "Watcher durability + visibility" is done (`6cd3b760`, `b698af9e`).** A
`toolkit.run` failure used to tear the context down and drop the reason on the
floor — so every author wrote `catchAll(() => Effect.void)` to dodge that, and
bought a region that says "Watching" while nothing has been watched since
Tuesday. `run` takes a `label` now and the failure's first line rides the queue
with it, onto the issue `detail` rail the renderer already had:
`poll pull requests: gh auth token expired`. And `supervisedLoop` is on the
`tend` surface so the dodge stops being the only shape available — defects
escape on the spot, weather backs off (doubling to eight intervals or five
minutes, never under the interval, reset on success), health is reported only
when it changes, and `giveUpAfter` hands the last error back to core. The three
pr watchers adopted it; "watcher" is still a userland word. Renderer: zero
changes, as specified — that is three tickets running (08, 09, 10). Gates **871
bun / 0 fail**, types clean. No Rust touched, so cargo is unmoved at 110.

**Owed, manual:** break a watcher's token in the installed app and confirm the
region shows the labelled line, then fix the context and watch the
fingerprint-change reactivation clear it. Joins the three manuals above.

**11 "Lightweight ad-hoc contexts" is done (`ff5bc865`, `43e22363`,
`89ce5c4b`).** A one-off context is a copy now, not a design.
`examples/contexts/starter` is the whole thing an author starts from — a 93-line
entry with one `defineContextCommand` and one presentation button, both opening
the same plain login shell (`/usr/bin/env bash -l`), plus a README saying `cp -R`
is the install and pointing at the two things they will want next.
`scripts/install-context-types.ts` (`bun run install-context-types [--root]`)
writes the editor half beside the contexts directory: a marker-guarded
`tsconfig.json` — delete its first line and it is yours — and a types-only
`node_modules/` marked `.tend-vendored`, which refuses to delete one it did not
write. The `tend` package in it is **generated**, by declaration emit rooted at
`src/context-surface.ts`, so it cannot drift from what the daemon injects;
`effect`, the bun types and the node types are copied declarations-only (707
files, ~14 MB, about a second). One test carries the whole promise: it reads
that generated `tsconfig.json` the way a language service does and compiles a
sample context *and a verbatim copy of the starter* against the vendored tree
alone, asserting nothing at all comes back. Everything written is a sibling of
`contexts/`, so discovery and the fingerprinter never see it — proven, not
argued. Shared plumbing stayed docs-only (`~/.config/tend/profiles/`, relative
import, no mechanism, no launch helpers on the `tend` surface). And the Context
Builder now sizes the job before designing one: small means copy the starter,
three questions at most, no companion and no board. Gates **885 bun / 0 fail**,
types clean. No Rust touched, so cargo is unmoved at 110.

**Owed, manual:** run the types script against the real `~/.config/tend` and
copy the starter into `~/.config/tend/contexts/` — confirm the editor
autocompletes `tend` imports and the context appears live with no daemon
restart. Joins the manuals above.

**13 "The builder's program is user configuration" is done (`aecb3711`,
`5fe491dd`).** The daemon no longer compiles in one person's agent as the
program behind "Create context". It loads a `ProgramLaunchAdapter` from
`<profiles>/context-builder/tend.builder.ts` — the sibling of the configured
contexts directory, derived rather than a settings key, because that directory
already *is* 11's sanctioned import root — through the same bundler a context
is built by, so the default export may be the adapter or a function handed the
same environment a context factory gets. It is read **per builder start**, so a
profile copied into place while Tend is running works on the next press, and an
active builder session costs no load at all. Without one, the button is honest:
*No Context Builder program is installed.* — and a profile that will not build
says *The Context Builder program could not be loaded.* instead, two codes
because they are two jobs; the daemon prints the bundler's own sentence and
serves everything else normally. Both offenders are gone (the sidecar's
`examples/` import; core's `piContextBuilderAdapter`), and
`src/core-imports.test.ts` scans every non-test file under `src/`, `ui/src/`,
`src-tauri/src/` so the class of hole cannot reopen quietly — verified red
against the pre-13 tree, ~30 ms. Renderer: no change, the failure banner already
shows the safe message and offers Retry. Gates **899 bun / 0 fail**, types
clean, `build:sidecar` builds a daemon that does not need `examples/` to exist.
No Rust touched, so cargo is unmoved at 110.

**Owed at the next install round — before it, not after:** copy the builder
profile into the real config, or Create context goes honestly unavailable on
the new build.

```sh
cp -R examples/profiles/context-builder ~/.config/tend/profiles/
```

Checked 2026-08-01: the installed `~/.config/tend/profiles/pi-personal-subscription/profile.ts`
is byte-identical to the repo's and already exports the adapter that entry
imports, so this one line is the whole prerequisite.

**12 "Animated session hand-off in the hero" is done (`7605556b`).** The claim
the whole page rests on — sessions move between contexts — is now something you
watch instead of only read. In the hero mockup `Checkout implementation` says
*done here — passing it to review*, lifts out of Workers on a tilt and a
shadow, leaves an open dashed slot behind it, crosses the canvas over about
nine tenths of a second drawing its path in the accent (the same
stroke-dashoffset idiom the agent-board section uses), and lands in PR Reviewers
as the same card: same title, same agent, same `Running` stamp, saying *still
running — PR Reviewers has it now*. Workers drops to `1 session` when it leaves
and PR Reviewers rises to `3 sessions` when it lands, and the floating session
window's breadcrumb turns from `Workers /` to `PR Reviewers /` — the proof that
the thing that moved is the thing still running in that terminal. Nothing
pauses and no state is invented, because what transfers is control, not work.
Under `prefers-reduced-motion: reduce`, and under 881px where the columns stack,
the mockup holds its rest state — the same way the typewriter, the caret and the
board entrance all go quiet — and `01 · What it does` still tells the move in
machine rows. One file, no library, no new token. Gates **8 site / 0 fail**;
nothing outside `site/`, `docs/` and `.scratch/` was touched. QC captures in
`docs/ui-audit-20260801-hero-handoff/` (rest, leaving, travelling, arrived,
settled, both themes, plus reduced motion, 390 wide and the whole page).

**14 "The board defaults off and calls itself experimental" is done
(`f858f0b0`).** Brian, during the 0.1.2 smoke round: *"make the board disabled
by default and the flag in settings mention is 'experimental'"*. Prop 2's
resting position is now off. `boardEnabled` absent means **false** in the Rust
settings (`#[serde(default)]` on the bool, and `skip_serializing_if` inverted so
the key is written only when the board is on), in the renderer — where
`decodeNativeSettings` resolves the default at the decode boundary instead of
handing readers an optional key, and `boardEnabledIn` answers `=== true` — and
in the pi extension, where a settings file it cannot even read now leaves
`board_update`/`board_look` unregistered, because an unreadable file must not
hand an agent an experimental surface nobody asked for. 08's "file-only, no
Settings UI" call is reversed: one checkbox sits at the foot of the settings
form reading **Shared board (experimental)**, and `readSettingsForm` reads it
instead of carrying the draft's value through — the carry-through 08 guarded
against has a real field now. Nothing migrates: a `settings.json` with no key
simply goes dark on the next build. Gates **900 bun / 110 cargo / 0 fail**,
types clean on all three projects, sidecar + build clean.

*Live half owed at the next install round:* a fresh build must show **no** board
surfaces — no chips, no window column, no board tools — until the Settings
checkbox is ticked, and ticking it must bring them all back. This inverts the
08 glance-check below: the smoke is now "board quiet by default, toggle brings
it back", not "flip the file and watch it go".

**15 "Simplify the app: hand voice retreats to the agent" is done
(`63b587b9`), installed at 0.1.4.** Brian, with a screenshot of the live app:
the sketch went too far and got hard to read; and per his call, Fable
implemented this inline — no Opus for design work. The hand voice keeps
exactly three homes — the agent's own session line, the wordmark, and the
board's drawn marks — and every configured surface prints: margin notes in
firm small sans with their tone, all four stamps as one straight chip recipe,
authored buttons as real buttons (the freehand `ActionFrame` SVG deleted),
checkboxes as clean squares, labels in sans. The root inversion:
`canvasMarkVoice` sketches only elements stamped `author: "agent"` — the
shipped agent path stamps every element it merges, so agent boards keep their
charcoal, while context-authored presentation prints by definition. Gates
**900 bun / 0 fail**, types clean. QC `docs/ui-audit-20260802-app-simplify/`.

**16 "The landing shows what a fresh install shows" is done.** The hero
dropped every board surface (chips, peek, "full board ↗" — the keep-the-peek
call was superseded by 14's default flip), `.stamp` is byte-for-byte the app's
chip recipe, ticket 12's mover flies with only its RUNNING chip, §03 tells the
redrawn line (the app prints, the agent's own words handwrite), and §04
discloses the board as experimental and off by default. The narrative margin
notes keep their hand — the page is the narrator there. Site suite **8 / 0**.
QC `docs/ui-audit-20260802-landing-align/`; doctrine recorded as
`design-qa.md` revision 2026-08-02.

**17 "Limitless session presentation" is decided, twice.** The audit found the
gap and named it in one sentence — the outside world is session-granular and a
context's authoring surface is region-granular, so the only per-session visual
state a context controls is which region the card sits in — and then Brian threw
out the answer it had earned. First: *"This suggests you are thinking of an
interface that couples to the examples I gave… The context just allows the user
to render whatever and the Tend SDK provides the primities."* Then, bigger:
*"something closer to a React Library that provides components… the user is
given the current view as the default view but is free to pass a custom one.
FULL LIBERTY!"* The group/rank/depth/marks channel died before it was born.

**18 "The context view library" is done.** A context may ship `tend.view.tsx`
beside its `tend.context.ts` and own its region's interior. Absent leaves
today's rendering — which is now *itself* composed from the exported
components, so parity is by construction and the 362 renderer tests are what
prove it. `tend/ui` hands over the furniture the region was always made of:
`SessionList` / `SessionCard` (with a `trailing` slot) / `SessionTitle` /
`AgentLine` / `SessionState` / `SessionActions`, `RegionTitle` / `StatusNote` /
`EmptyState`, `PresentationStrip` / `Artifact` / `Board` / `ActionButton` /
`TextInput` / `Select` / `Checkbox`, `Chip` / `Stamp`, `useContextView()` /
`useActions()` — and no `Handwritten`, deliberately: the hand is the agent's own
line, and a view importing one is told so by the bundler, naming the symbol. The
wire carries dumb **uncapped** JSON (`setPresentation({ data })`) that Tend
never looks inside, and `presentation.text` — accepted, stored and shipped for
months, deliberately never rendered — is gone from both sides with no shim. The
daemon bundles the view browser-target per fingerprint with React and the
library external (read off global symbols, the idiom `effect` and `tend`
already arrive by) and serves it at `GET /v1/contexts/:id/view`, with its
`uds.rs` allowlist arm and fixtures. The renderer imports it from a blob URL
inside an error boundary, which cost the CSP exactly `script-src 'self' blob:` —
an inline import map would have cost the whole shell `'unsafe-inline'`. Build,
load and render failures all land in one place: **"Context view could not be
rendered"**, the failure's own first line labeled by job, over the default view,
with **Open source** and no Retry. A broken *view* never takes its context down.
`examples/contexts/pr-fleet` is the copyable material — needs-fix / merge-ready
/ waiting lanes built from its own JSON, the failing check as a `Chip`. Gates
926 bun / 110 cargo / 0 fail, types clean, sidecar + build clean.

**Owed at the next install round: the view library ships in the app bundle.**
`tend/ui`, the loader, the CSP change and the retired `text` channel are all in
the binary — a version bump and an install are what put them in front of Brian.
Two things go with it: re-run `bun run install-context-types` against the real
`~/.config/tend` (the generated `tend` package grew a `./ui` subpath and React's
types), and copy `examples/contexts/pr-fleet/tend.view.tsx` +
`fleet-view-data.ts` into the installed fleet context to see a custom region on
the live canvas. Nothing about the loader has been exercised in a real webview
yet — the blob-import step is the one seam no test environment has.

**The map is walked; nothing is chartered.** 04 → 18 resolved — the four
daily-driver frictions, the say-it surfaces, the design simplification pass, and
now the region handed over to the contexts that fill it. Beyond that: the
glances owed above, and Brian actually using this daily. The wrap handoff is
`tmp/handoff-two-props-12-or-wrap.md`.

Everything below this section is the board/canvas state as of the checkpoint.

## The board draws like the landing (`769e55cc`)

Brian pointed at the landing vignette: "that's what we aim for" — the sketch
look of the shapes, Excalidraw-grade; plus a side toolbar, a better color
picker, and hotkeys. What shipped on top of `ccd8dbf0`:

1. **The hand grew up.** `sketchLine` bows every line off-axis with endpoint
   overshoot (the rough.js idea), `sketchEllipseLoop` closes past a full turn
   through smoothed midpoints. Two pens inside one idiom (`sketchPenFor`):
   the agent's charcoal doubles every outline loosely; the user's fineliner
   takes one firm pass with a quieter waver. Authorship still reads at a
   glance — without the sterile "plotted" look the first cut had.
2. **Side island + picker + hotkeys.** Tools float in a vertical island at
   the board's left edge; the ink picker is a current-color button opening a
   palette popover beside it; hotkeys P/R/O/A/T/E + 1-4 live on the board
   wrap only (the terminal never loses a key). On a cramped board
   (wrap < 280px tall — the sidebar tile) the island falls back to a compact
   row ABOVE the paper, because the vertical overlay blanketed a 180px
   drawing's left edge and ate presses — found live when a Playwright drag
   landed on a tool button instead of the paper.
3. **Focus discipline, relearned.** A press only takes focus for hotkeys
   when no note entry is in play; focusing the wrap mid-press with an entry
   open re-enters the blur/commit choreography and the entry silently loses
   its keys (happy-dom showed it as an entry that ignores Enter).

**Session-refs exploration** (Brian: "have a subagent explore, but not
implement right away"): the brief is at `docs/canvas-session-refs-brief.md`.
Recommendation: typed `refs` property BESIDE the ink on the canvas component
(DOM chips over the paper; ids of Tend entities only, resolution fails
closed), NOT a drawn `ref` element kind. One real hazard found: the pi
extension's `buildCanvasBoardDocument` rebuilds canvas properties from an
allowlist, so any new property must join the carry-forward list in the same
commit or the agent's next draw silently drops it. Six open questions for
Brian in §5 — nothing implemented.

## The previous round: texture is authorship (`ccd8dbf0`)

Brian asked for an Excalidraw-inspired board where agent and user share the
same tools and palette but a **distinct texture tells you who drew what**,
and for the turns/revisions counters to go. What shipped:

1. **Two hands, one grammar.** `canvasMarkVoice` (ArtifactPanel.tsx): marks
   authored `"user"` print — solid clean lines, upright sans type; everything
   else sketches — deterministic wobbled double-pass ink (mulberry32 seeded
   per element geometry so repaints never shimmer) and Caveat handwriting.
   `mono` stays the machine-receipt voice, so the board now carries three
   voices: machine prints, agent handwrites, user types. (Framing later
   rejected by Brian 2026-08-01 — no voice counting; the taxonomy is two
   design languages, dynamic vs static, see `design-qa.md`. The textures
   themselves are unchanged.) Local drafts stamp
   `author: "user"` at creation, matching the daemon's merge stamp — WYSIWYG
   before and after the hand-back lands.
2. **Tool parity.** The user's toolbar is the agent's element grammar: pen,
   rect, ellipse, arrow (drag-to-draw, anchor-normalized for any drag
   direction), text, erase — behind an Excalidraw-style icon island (lucide
   icons; accessible names stay the plain words, so tests select by
   `name: "rect"` etc.). Tiny drags are discarded (< 6px shapes/arrows).
3. **Counters gone.** `· revision N` off the sidebar board bar, `revision N`
   off the artifact panel header and chooser rows (archived tag stays).

Verified in the vite harness with REAL pointer drags (Playwright `page.mouse`
— synthetic `dispatchEvent` pointer events die at `setPointerCapture` in real
Chromium; happy-dom's stub hides that, another invisible-layer lesson) and by
pulling the bitmap via `toDataURL` (element screenshots of a live canvas race
the paint and come back blank — pull the data URI instead). Light + dark both
hold; the user's clean red ellipse against the agent's wobbled boxes is
unmistakable. Gates 812 bun / 97 cargo / 0 fail.


**The dark-canvas defect is FIXED (`f595483e`), captures prove it
(`9730a3bc`, `docs/ui-audit-20260730-canvas-dark/`).** Brian answered the
open decision by pointing at the landing page: the board is not white paper
in a dark room — the paper itself is themed (obsidian + cream ink + brass in
dark; warm card + near-black + cobalt in light). And the landing's own copy
("status lines are for glancing") settled the strip question: a glance is a
handwritten line, not a bitmap.

What shipped, in `ui/src/ArtifactPanel.tsx` + `ui/src/styles.css`:

1. **The bitmap reads theme tokens at repaint time** — new `--canvas-paper` /
   `--canvas-grid` (dot grid, painted into the bitmap) plus the four existing
   inks `--ink`/`--brick`/`--accent`/`--green` (the dark values were already
   the landing's). Stored element hexes stay CANONICAL — no grammar change,
   no migration; `resolveCanvasInk` decides what a hex draws as per theme,
   and an out-of-palette hex that would sink into the paper (WCAG-ish
   contrast < 1.8) falls back to the theme ink rather than vanishing.
   Swatches display the themed color, store the canonical hex. Theme flips
   repaint for free: appearance is React state, and the repaint effect is
   dep-less.
2. **A still canvas of nothing but text renders glance lines** (hand voice,
   `mono` gets the print voice); an empty one renders nothing. The
   interactive board keeps its drawing surface either way. Strip compositions
   in `examples/` were NOT touched — the fix is renderer-side, so no config
   re-copy is needed.

Guards: palette-resolution + luminance-fallback + glance/bitmap-boundary
tests, and a CSS ratchet pinning the dark block to its own
`--canvas-paper`/`--canvas-grid` — no DOM assertion can see a bitmap go
white, which is exactly how this escaped. A `presented`-state fixture
(`pr-medics`) keeps the glance shape under visual review; `boards-dark` and
`presented-dark` are the states to capture.

**Trap that nearly bit again:** yesterday's vite dev server was still alive
on :5199 serving the pre-fix bundle; the fresh one came up on :5173. A
capture from the stale port would have measured yesterday's code and called
the fix broken. Check the port your own `bun run dev` prints.

## Where everything stands

Branch `claude/shared-canvas-poc`, worktree `/Users/brianmeier/dev/tend-wt-canvas`,
NOTHING pushed (standing rule — local main is deliberately ahead of origin):

- `b5eddd82` standalone PoC (`tend/prototypes/shared-canvas/`; dev servers on
  :4747 (PoC) and :5199 (vite visual harness) may still be running)
- `10079898` session board = one shared canvas: element grammar in
  `src/board.ts` (stroke/text/rect/ellipse/arrow + color/author/mono), marks
  rail `POST /v1/sessions/:id/artifacts/marks` (merge daemon-side, author
  stamped, erase-by-index revision-gated, notice = counts through the 3KiB
  interaction rail as session input), delta-only pi tools
  `board_update`/`board_look` (extension does read-merge-write; model never
  re-emits the board), pi's duplicated 26-type compiler DELETED,
  `board-parity.test.ts` shrunk to the element grammar
- `cb3d8d09` full vocabulary teardown: **the perceiver rule** (recorded in
  `docs/board-api.md` header) — perceiver-read surfaces draw, code-consumed
  controls stay typed. Survivors: `canvas, text-input, select, checkbox,
  button, stack, row`. Recorded losses: live session-refs, ask-attention
  (agent-status channel instead), dispatched plan ticks. Legacy stored boards
  render fallback boxes naming each retired type until the first draw
  replaces them. pr-medics fleet board is a pure function drawing elements;
  board-agent composes elements from intent.

Gates at `cb3d8d09`: **796 bun / 97 cargo / 0 fail**, types clean (three tsc
projects). Live-path e2e `src/canvas-live-path.test.ts` proves the loop on a
real socket: real serveTendApi + daemon-minted agent capability + real
pi-extension + real wire client; a forged `author:"agent"` is overwritten to
`"user"` on the wire; a replayed revision gets 409; only zellij and the model
are faked (`createDefaultTendWireClient` takes an injectable env,
wire-client.ts:344).

## The live loop feel-test found two real defects (both FIXED, `6793483b` + `59767f71`)

Brian drew on a worker's board and hit both within minutes — neither was
reachable by any gate we had:

1. **Hand-back errored "Tend's local service could not be reached."** The
   webview reaches the daemon through the Rust bridge (`src-tauri/src/uds.rs`),
   whose `validate_request` allowlists every path — and the marks route
   shipped without an arm. The bridge refused the POST as
   `bridge-invalid-request`, and daemon-rpc wears ANY invoke rejection as
   daemon-unavailable, so the symptom pointed at a dead daemon that was fine.
   The live-path e2e drives the bun wire client over the real socket; the
   bridge exists only in the installed app. **Rule: a new daemon route isn't
   done until `uds.rs` has its arm** — nothing structural enforces this yet.
2. **The text tool couldn't type.** The entry input mounts and autofocuses
   during pointerdown; the compat mousedown that trails it moves focus to the
   body, and that blur commits an empty draft and unmounts the input before a
   key lands. Headless tests never fire the compat event — real pointers do.
   The surface now cancels the mousedown, and a canvas press is what settles
   an open note (pen and erase included), doing the job the blur used to.

Related caution: the bridge caps POST bodies at 64KiB (`MAX_REQUEST_BYTES`).
A very heavy hand-back — a dozen max-length strokes — would be refused and
wear the same "could not be reached" costume. Not today's problem, but if it
ever bites, the fix is a friendlier error (or chunked hand-backs), not a
bigger cap alone.

## The install (updated 2026-07-31 ~19:12 — `769e55cc` is the live app)

Sixth install, after the landing-look round: old app at
`~/.Trash/Tend-pre-boardlook-20260731-191205.app`; fresh daemon
`64080efb…`, three contexts active, idle at TERM. Gates 814 bun / 97 cargo /
0 fail.

## The previous install (2026-07-31 ~18:23, superseded)

Fifth install, after the board-UI redesign: old app at
`~/.Trash/Tend-pre-boardui-20260731-182322.app`; fresh daemon `0d2f2196…`,
three contexts active. The daemon was idle at TERM — the feel-test worker
(`worker-62623ce6…`) had ended, so resuming the feel-test needs a fresh
session. Gates 812 bun / 97 cargo / 0 fail.

## The previous install (2026-07-31 ~17:30, superseded)

Fourth install, after the two feel-test fixes: old app at
`~/.Trash/Tend-pre-boardfixes-20260731-173008.app`; fresh daemon
`dfcc6aa4…`, three contexts active. The daemon was TERMed with ONE session
alive (`worker-62623ce6…`, workers) — it survived in zellij and the new
daemon re-adopted it, first live proof of that path. Gates 808 bun /
97 cargo / 0 fail.

## The previous install (2026-07-31 ~12:04, superseded)

Re-installed after the board-chip fix: **no board, no chip** — the session
titlebar toggle renders only once the artifact fetch lands with views
(clicking it over empty views was a dead-feeling pulse; Brian hit the same
symptom's sibling on the LANDING page, where two of three mockup `board`
chips were bare spans — fixed in `e72a3a93`, deploys with the next push).
Daemon idle before TERM; old app at
`~/.Trash/Tend-pre-boardchip-20260731-120437.app`; fresh daemon
`3a3b61f4…`, three contexts active, zero issues. Gates 804 bun / 0 fail.

The prior install (2026-07-30 ~14:07, themed build `9730a3bc`): old app at
`~/.Trash/Tend-pre-canvastheme-20260730-140711.app`. No config re-copy was
needed for either — neither fix touched `examples/`. The earlier install
notes below still describe the procedure and its hazards.

## The previous install (2026-07-30 ~11:00, superseded)

- New bundle at `/Applications/Tend.app`; previous app preserved at
  `~/.Trash/Tend-pre-canvas-20260730-110037.app`. The old daemon was TERMed
  BEFORE install (stale-daemon adoption hazard); fresh daemon verified by
  instance id over the socket.
- `~/.config/tend/contexts/{pr-babysitters,reviewers,workers}` +
  `profiles/pi-personal-subscription` re-copied from the branch examples.
  Backups at `~/.config/tend/backups-20260730/`. **Gotcha found the hard
  way:** backups must live OUTSIDE `~/.config/tend/contexts/` — discovery
  scans every subdirectory, and a backup's `tend.context.ts` triggers
  `duplicate-context-id`, flipping every context to unavailable. After moving
  the backups out: 3 contexts active, zero issues, marks route live.
- Driving the local daemon: bun `fetch(url, {unix: sock})`; curl POST is
  hook-blocked, curl GET is fine. `/v1/canvas/stream` is **NDJSON, not SSE**.

## Next session, in order

1. **Resume the live loop feel-test** (fresh session — worker-62623ce6 has
   ended): the two feel-test defects are fixed and installed, hand-back and
   text notes work, and the board now has full shape tools + author
   textures. What's still unmeasured is the FEEL: hand-back → notice →
   `board_look` latency; auto-handoff-on-pause exists only in the
   standalone PoC, not the app.
2. Carried items: devbox live checks (box is DOWN; starting it =
   `gcloud compute instances start dev-brian`, zone us-west1-a, project
   theoai-devservers — ask Brian, you cannot run it); remote-daemon phase 5;
   `repositoryPath` sweep flag from the storage seam
   (`docs/context-storage-seam.md`).
3. Smaller: the strip glance ignores element geometry (document order only) —
   fine for today's single-line strips, worth revisiting if a context authors
   multi-column glance text. And `/v1/contexts/{id}/board` 400s
   (`context-board-unavailable`) for all three contexts — consistent today
   (no summaries → no chips render), but if a context starts composing a
   board and summary/document ever disagree, the chip renders and the panel
   errors.

## How to work this (unchanged, Brian-endorsed)

Orchestrate, don't implement — subagents per lane (this session: w1 src /
w3 ui / w2 examples / w4 e2e, each gated in isolation, integrator runs full
gates). Absolute paths everywhere (a zoxide `cd` shim hijacks bare `cd` and
resets cwd, and it eats stdin pipes to nested `claude -p` — pass prompts as
argv). Gates from `tend/`: full `bun test` + `grep "(fail)"` (never tail away
failing names), `bun run check-types`; cargo needs BOTH `bun run
build:sidecar` and `bun run build`. `bun test src/` from tend/ ALSO matches
`ui/src/` — isolate lanes from the workspace root with `tend/src/`,
`tend/ui/`, `tend/examples/`. Never push. Never `rm -rf` (hook). Distrust
green: run validators on real bytes, and don't probe React state
synchronously after dispatching events.
