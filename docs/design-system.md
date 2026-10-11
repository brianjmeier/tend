# Tend design system

`packages/kit/src/design-system.css` is the shared Tailwind v4 stylesheet.
Desktop and mobile import the same sheet. Station-view compilation compiles the
utilities a view uses and strips the token block, so a view reads the host's
`var(--color-*)` at runtime and follows a palette change without a rebuild. The kit in `packages/kit/src/`
contains presentational components composed from utilities. Shared application
behavior belongs in `packages/renderer/src/`, not in the kit.

## Tokens and voices

The `@theme` block defines colors, spacing, typography, radii, and elevation.
Dark appearance swaps tokens under `[data-appearance="dark"]`, and isolated
station frames receive the host's appearance with every load and update.
`packages/kit/src/tokens.ts` mirrors every role the sheet declares, and
`packages/kit/src/token-contrast.ts` lists every foreground/background pair the
kit draws: `tokens.test.ts` holds each one at 4.5:1 for text and 3:1 for edges,
focus rings and marks, in both appearances, after translucent roles are
composited over paper. Change values in the sheet and `tokens.ts` together; add
a pair when a component draws a new combination.

Station colours are six palette slots (`--color-station-{1…6}-{mark,wash,text}`),
handed out like labels and never named for a station; see
[F1-E](foundation-f1-f2.md#f1-e--station-colours-work-like-labels). Copies that
cannot import the sheet — the mobile launcher (`apps/mobile/bootstrap`) and the
browser chrome colour — are pinned to `tokens.ts` by
`apps/mobile/bootstrap/bootstrap-tokens.test.ts`.

A board draws from its own tokens, not the app's roles: `--color-board-ink`,
`-accent`, `-green`, `-amber`, `-brick` and `-muted` for the six colours a shape
may wear, and `--color-board-selection` for the selection's halo, handles,
marquee and bind-target outline, and `--color-board-presence` for the agent's
dashed selection ring and its label; no shape can wear either. A selected shape keeps
its own colour and gains the halo. A Mermaid diagram on a board draws from the
same tokens, and tints its notes with `--color-board-accent-wash`. Board ink, green and amber are the app's tokens; the rest are the
board's own. The values live in `packages/boards/src/board-palette.ts` too, and
the agent's board image draws the light ones. `design-system.test.ts` pins the stylesheet to that palette, keeps
every colour at 3:1 on the board's paper, and keeps every pair, the selection
and the presence included, at least ΔE 20 (CIE76) apart in both appearances. The app accent is
untouched: in dark it is champagne, which a board cannot tell from amber, so
the board accent stays indigo in both appearances.

Named `@utility type-*` voices carry recurring text treatments. Compose ordinary
layout utilities at the call site; add a named voice only for a recurring
semantic treatment. The sheet uses its own base reset and does not import
Tailwind Preflight. Avoid introducing a second stylesheet full of component
classes: `design-system.test.ts` guards the kit-first utilities contract.

Geist is the chrome face, the agent's own line included (ledger g-q21 retired
the handwriting voice); Caveat is reserved for the wordmark. Both faces are vendored under `packages/renderer/public/fonts/`, so
packaged screens do not depend on a font CDN. Keep font files and measured
reference metrics aligned.

## Shared and authored components

The public `tend/kit` surface carries component source into station-owned
`.tend-ui/` directories. Component props and existing externally consumed
selectors are compatibility contracts even though the internal implementation
uses utilities. The kit depends on neutral protocol/board contracts and must
not import renderer or application implementations.

`Desk` is the shared chat and board composition. Tend uses it for every session
chat, chats placed in authored detail views, and conversation board windows.
It owns resizing, tucking and restoring its regions. Given the session's files,
it adds a Files region, tucked until opened: the session's working folder as a
read-only tree and one open file, re-read every two seconds while the region is
visible. Given the session's latest reveal (`sessions.reveal`), it opens that
file or board once, remembers in its layout bytes which reveal it has shown, and
keeps one chip above the chat that shows it again. Renderer adapters supply the
conversation, board, files and layout persistence. Session openings do not depend on a station's `Desk`
export. That export remains available for opaque authored detail keys.
An authored detail view that supplies its own board places its conversation
inside the same kit `Desk`; the conversation reuses that Desk instead of
opening a second board.

The stylesheet declares source roots explicitly because the shared kit and
renderer live outside either application's Vite root. When adding a new source
root, check both desktop and mobile builds for missing utilities.

Station-authored views may use Tailwind utilities. The daemon's
`apps/daemon/src/stations/station-view-styles.ts` compiles a cached,
content-fingerprinted sheet per station against the shared tokens and
embeds it in the view bundle. Candidate scanning includes that station's own
source, its carried `.tend-ui` source, the `lib/` directory beside it, and the
adjacent authored `ui/` directory — no other station's source, so one view's
bad class fails that view's build alone, naming the file. Authored
layout and projections remain the station's responsibility; see
`examples/ui/presentation.md` for navigation and action projection.

## Verification

Run the kit tests, renderer tests, and desktop/mobile builds after a shared
style change. `packages/kit/src/design-system.test.ts` checks stylesheet
ownership; `tokens.test.ts` checks palette and contrast; component tests check
behavior and markup contracts. Use the fixture harness at
`visual.html?state=<name>` for browser inspection, including both appearances
and narrow phone widths. Fixture code lives in `tooling/visual/src/`.

## Adoption conventions (September 2026)

Use `Press size="comfortable"` for the 32px desktop action treatment; `sm`
remains compatible with existing copied views. Icon row actions use 28px boxes
with at least 6px vertical clearance. Do not enlarge every control to 44px;
touch layouts have their own target treatment. `describedBy` connects Press or
IconButton to an always-visible reason when an action is unavailable. A menu
row that cannot be chosen (the Provider menu's missing or signed-out program)
is blocked with `aria-disabled`, never `disabled`: it stays focusable, and its
reason is visible text under the label, reachable by keyboard and touch.

Accent-filled controls use `text-accent-foreground`, never a fixed white label.
Switch thumbs and elevation use `control-thumb` and `shadow-thumb` in both
switch compositions. FileEditor reads named type tokens. The dark palette lifts
surfaces and secondary text; contrast tests retain their previous minimums,
including the separation of human turns from the surface.

`Row actionLayout="visible"` and `PrRow actionLayout="visible"` reserve ordinary
actions in flow. `PrRow numberContent` can contain `Link variant="ink"` for a
number that links out in the one link voice. Callers decide action priority and eligibility. In
Brian's examples the relevant next action stays visible; Rename, Archive and
Mute belong in More. These are authored workflow choices, not Tend rules.
Narrow row layouts respond to their container, not only the window.

The PR lane (PR lane density, 14 September 2026 — canvas
https://claude.ai/code/artifact/09a6af8f-9621-4f65-bd91-e820c1b56df9) is one
40px line per row: dot · id · title · Next · gate bar · age · acts, every column
but the title fixed. Next is the gate's name in mono then the reason in ink, in
GitHub's words; the acts are a Draft switch pinned left (optimistic — it flips
on the press and back on a refusal), a 104px lead press (28px `md` with a 32px
hit box, glyph pinned, word centred) and ⋯ pinned right. `LandingBar
size="table"` is 40px a segment under `LandingLegend`, whose cells name the
gates — CI · Review · Rebase · Merge — over their own segments. Under 1100px
the words take two lines beside the acts and the bar goes; under 640px the
Draft switch goes too. The row's composition is the example's; the bar, its
legend and the gate words are the kit's.

Optimistic by default (October 2026, `backlog/optimistic-ui/audit.md`). A press
never disables itself for its own wait: `busy` is paint, `disabled` is a fact
about the world (no words, no target). The view shows the asked-for state at
the press with the kit's `useIntents`, the snapshot settles it, and a refusal
rolls it back with its reason beside the row; a second press on the same row
composes over the first. Tend never answers "try again" for a state it will
reach by itself — the station records the ask and returns, its loop does the
work, the draw shows the ledger. A press that must wait (pairing, a sign-in
code, an update download, an external consent) keeps its wait and says so.
`packages/kit/src/optimistic-by-default.test.ts` holds every file to a ledger of
`disabled={…busy…}` and "try again" sites; a new one fails it, a fix lowers it.

Time left is a shrinking hairline, never a number (October 2026). Whatever
ends by itself — an act waiting on Undo, a toast or a suggestion that leaves on
its own, Day's wait before AFK starts — draws kit `TimeLeft` along its
container's foot (`relative overflow-hidden`): a 2px accent bar that shrinks
from full to empty over the stand, in the `animate-time-left` keyframe with the
stand's length and start set inline, so nothing re-renders while it runs. The
stand is `{ startedAt, ms }` on the kit's timers (`useTimers`), so a bar drawn
mid-stand opens part-way down; `isPaused` holds it still where the surface
already holds its clock (the pointer over a suggestion). Reduced motion steps it
once a second. A screen reader hears a progress bar named by its label with the
seconds left when it was drawn. A toast whose caller lets it go after
`TOAST_MS` passes `standsMs`; one that stands until replaced passes nothing.

Subagent decks use available columns without reserving empty columns for a lone
card. Model/effort metadata wraps below the title. The session's live indicator
has its own left-aligned strip directly above the composer. Toolbar glyphs share
one icon slot so every keyboard shortcut has the same baseline.

The first-party audit leaves intentional exceptions: terminal ANSI colors and
zoomable font metrics, board-world geometry and user-authored colors, QR black
and white, vendor renderer internals, and semantic native input/select controls.
Custom authored views may choose different styling. This is not a prohibition on
user colors or components. Do not replace a semantic native control with Press
just to standardize its appearance.

`visual.html?state=design-adoption` mounts the actual example views with invented,
disconnected data, plus 0/1/multiple subworkers, 300/420/800/1000/1400px pane controls, and
light/dark appearances. It supplements the broader KitSheet and behavior suites.
The setup sync for this change was inward from `ai-sharing/brian-setup/tend` into
`examples/stations/brian`; runtime selection state was excluded. Outward syncing
is a separate user-controlled step.
