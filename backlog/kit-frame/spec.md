# The app drawn from the kit: frame, talk, Home

Written 27 November 2026. Brief: `~/dev/tend-worktrees/kit-FRAME.md`. The
design held to: the prototype in `~/dev/tend-worktrees/tendy-kit/`.

## Why

The owner installed 0.1.7 and said: "0.1.7 looks nothing like the design".
Main holds the kit (47 parts, their drawings, the kit page, the daemon
keeping a description per Tendy and taking presses back), but the running app
still draws the old Home, tabs and panes. It never reads a description and
never sends a press.

His rulings on the prototype, in his words:

- "I like this a lot."
- "The sidebar should be part of The Kit, not special. Is just used by Home.
  Same thing with the layout around the home board and the cmd k combobox,
  all part of the kit."
- "this kanban board should also be part of the kit, and I love it."
- "The kit components should be generic, should say when they just take
  children plainly so they are composable."
- "We should not forget settings, and meta config. That should be part of
  that layout, but static. The user or Home's Tendy can't change it, but that
  does not mean is 'special' is how it is implement it. Is just tagged as
  internal."
- "The contrast when chatting to tendy here is bad. Let's add an overlay."
- One frame: "Tend can feel just like any other app, with provided templates
  for home and leads, but it can also be whatever you want it to be."
- "a given garden can show 'everything', but it will never attempt to replace
  the same level of detail each child".
- "No, I prefer the current fonts, keep them".
- "the best prototype is the real thing :)"
- On migrating: "when in doubt just migrate, only make sure you are not
  deleting features that are installed but not on the prototype and when in
  doubt ask."
- On Settings: "for settings in particular I dont want to keep the current
  screens, they suck. I want the builder to rebuild them to look like the
  design + migrating the missing settings and adding the other things I
  asked for like the graph fallback".

## What

One frame fills the window: a sidebar that is the tree of gardens, a top bar
with where you are and a way out, the gardens in the middle, and a bottom bar
holding the garden's Tendy and its talk field. Focusing the talk field dims
the garden and opens one opaque talk panel above the bar. ⌘K opens a
combobox over all of it. Every one of these is a kit part, shown on the kit
page; the frame itself is a description Tend ships.

Tabs, split panes, beside and their keys stay: they sit inside the frame's
body, which an `Outlet` seats. A garden in a tab is drawn from its Tendy's
description, or, until it writes one, from a template its role ships.
The design's keys work across it: arrows by position, single keys while
the garden has focus, and every key the app has today. Settings is rebuilt
from kit parts in the prototype's look, keeping every setting it has today.
Every role in use gets a template, and a Tendy's drawn page gets a part. Nothing installed is removed: the old regions retire
only once nothing reads them and only on the lead's go, against a list of
what goes and what replaces each item.

## What exists

- `packages/kit`: 47 parts in OpenUI Lang, `readDescription`, `problemsIn`,
  the press words (`KIT`, K1 to K25). A part holds others only through its
  `children` prop (`holdsAny`, `holdsOnly`); every other prop is plain words.
  The only action is `@Do("sentence")`, told to the garden's Tendy.
- `apps/app/src/descriptions`: one drawing per part, `Description` (text →
  drawing), `LiveData`/`Reading` (the one seam where live parts read `Data`
  and act through the app's `Acts`), `Place` (where coverings mount).
- `apps/app/src/kit-page`: every part's sample, drawn on fixture data.
- The daemon keeps one description per Tendy, sends them as the stream's
  `descriptions` list (K24), and takes `gardens.press` (K18, K19, K22).
- The running page: `garden-app.tsx` → `GardenShell` (tabs, panes, a tree
  rail), `regions/` drawing `board.draw` regions, `Talk` (transcript and
  composer), `SettingsPage`, `JumpPalette`.

## How, and why this way

**Navigation is the page's, not a Tendy's.** A `@Do` is told to a Tendy.
Stepping into a garden, stepping out, opening Settings are the page's own
acts (`Acts`: `open`, `jump`, `spawn`, `settings`), which live parts already
reach through `LiveData` (a Plot's "Step in" does). So the frame splits as
the kit already does (K6, K7):

- Generic layout parts, holding children plainly: `Shell` (holds any: a
  `Sidebar` goes to its side, a `Bar` to its top or foot, a covering part
  over it, the rest is its body and scrolls), `Sidebar` (holds any, folds to
  hidden with a control that tells no one, starts folded where the shell is
  narrow; a `Bar` inside it sits at its foot), `Bar` (top or foot, holds
  any).
- Tend's own parts that read the garden in view and act through `Acts`:
  `Gardens` (the tree), `Path` (where you are, with Out), `Head` (the
  garden's name, its Tendy, role and machine; holds presses), `Tendy` (the
  bar's seated Tendy, its talk field and Stop, with the overlay), `Jump` (the
  ⌘K combobox), `Open` (a press that opens one of Tend's own pages:
  Settings, the kit, Health, the archive), `Outlet` (where the page seats
  its own tabs and panes).
- "The garden in view" joins `Live` (`here: TendyId`), so the frame's text is
  the same for every garden and names no id.

**Talk is wrapped, not rebuilt.** The `Tendy` part's overlay holds a seat the
page fills (`SeatsIn`: talk, stop, outlet): the app hands it today's `Talk`
whole and the conversation's own Stop; the kit page hands it stand-ins.

**Internal is where a description comes from, not a word in it.** OpenUI Lang
has no tags. The frame and Settings ship in the app; no Tendy's `describe`
call reaches them, so neither the person nor a Tendy can change them. No
badge or caption says so.

**A Tendy's description draws only its garden.** An `Outlet` in a Tendy's
description seats nothing, so a description can never draw the tabs that
draw it.

**Templates live with their role** (the lead's lean, taken): a role ships its
garden's template beside its code; the daemon hands it out as that garden's
description until the garden's Tendy writes its own. Home's template ships
with Home's role. Nothing of the owner's own setup is in core.

**Checks once per part per render** (`kit-FINAL-b.md` finding 2): the verdict
per parsed props is memoised in `check.ts`. Taken in slice 3, where live data
starts re-rendering descriptions.

**Settings is rebuilt, not wrapped.** An inventory of every setting and
action comes first; the page is then drawn from kit parts. Fallbacks host the
`fallback-graph` editor once it lands, today's ladders editor until then. The
daemon's settings calls stay as they are.

## The slices

Each ends green (types, deps, the tests it touched; from slice 3 the whole
suite, the seal bed and the page build) and is looked at beside the
prototype at 1440 and 380, light and dark.

| # | Issue | Blocked by | Status |
| --- | --- | --- | --- |
| 1 | [Frame parts in the kit](issues/01-frame-parts.md) | | done |
| 2 | [Talk as a kit part, kept whole](issues/02-talk-and-settings.md) | 1 | done |
| 3 | [The app reads descriptions and sends presses](issues/03-descriptions-in-the-app.md) | 2 | done |
| 4 | [Keys, as on the design](issues/08-keys.md) | 3 | done |
| 5 | [The frame's presses the prototype has](issues/09-frame-presses.md) | 4 | done |
| 6 | [Settings rebuilt in the design](issues/07-settings-rebuilt.md) | 5 | |
| 7 | [Every role's garden from a template](issues/04-templates.md) | 6 | |
| 8 | [The old drawing retires](issues/05-old-drawing-retires.md) | 7, the lead's go | |
| 9 | [Phone width](issues/06-phone-width.md) | 8 | |

## Ruled

The owner ruled on 27 November: FO1 to FO14 in
`backlog/decisions-2026-11-23.md` (migrate what the prototype shows and
remove nothing installed; Settings rebuilt; keys; no Configuration page; no
Description panel; no Rest; the gardens inside Home as the sidebar's groups;
N, M and Esc; Home's needs as lines; Call back and Take back; ready jobs plus
today's fields; Send needs to the phone without a dollar cap; the tab strip
and panes stay; the Tendy seated; the sidebar open at 720). Also standing:
no second action (`@Go`), no rail, the kit page kept from the sidebar's foot,
a Tendy's description is the garden's body and the frame is Tend's.

## Ruled by the lead, 27 November

- "Starts work by itself" stays what it is today: a garden's automations
  setting and its banner "Automations are off".
- The start sheet with nothing offered is exactly today's fields: no empty
  "ready jobs" heading, no placeholder, no unused part.

## Later

Built only on the lead's word.

1. **"Started from"** (which template a garden began from): not built. The
   tree already shows what a Tendy grows inside.
2. **A Tendy offers ready jobs on the start sheet**: a tool for a Tendy to
   offer them, drawn on top of the sheet. With it goes a flow the owner
   named: the Tendy he plans with starts one builder per ticket, each a fork
   of its own session, so each begins with the whole plan in its context.
   The programs layer already launches a fork (`LaunchPlan.resume = { kind:
   "fork" }`, `can.fork`); nothing starts a Tendy that way yet.
