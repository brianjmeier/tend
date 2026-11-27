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

## What

One frame fills the window: a sidebar that is the tree of gardens, a top bar
with where you are and a way out, the garden in view in the middle, and a
bottom bar holding the garden's Tendy and its talk field. Focusing the talk
field dims the garden and opens one opaque talk panel above the bar. ⌘K opens
a combobox over all of it. Every one of these is a kit part, shown on the kit
page; the frame itself is a description, Tend's own, tagged internal. The
garden in view is drawn from its Tendy's description, or, until it writes
one, from a template its role ships. Settings sits in the same frame. The old
regions, tabs and panes retire once nothing reads them, and nothing a person
can do today goes without being listed.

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
  hidden with a control that tells no one; a `Bar` inside it sits at its
  foot), `Bar` (top or foot, holds any).
- Tend's own parts that read the garden in view and act through `Acts`, each
  drawn from generic drawings: `Gardens` (the tree), `Path` (where you are,
  with Out), `Head` (the garden's name, its Tendy, role and machine; holds
  presses), `Tendy` (the bar's Tendy and its talk field, with the overlay),
  `Jump` (the ⌘K combobox, built on Combobox's drawing), `Open` (a press that
  opens one of Tend's own pages: Settings, the kit, Health, the archive).
- "The garden in view" joins `Live` (`here: TendyId`), so the frame's text is
  the same for every garden and names no id. This is the prototype's answer
  to its question 5 (Head, Path and Tree read the current garden).

**Talk is wrapped, not rebuilt.** The `Tendy` part's overlay holds a seat the
page fills (as `Place` does for coverings): the app hands it today's `Talk`
whole, the kit page hands it a stand-in. Settings is wrapped the same way, as
a Tend-own part whose drawing is today's `SettingsPage`.

**Internal is where a description comes from, not a word in it.** OpenUI Lang
has no tags. The frame and Settings are descriptions Tend ships in the app;
no Tendy's `describe` call reaches them, so neither the person nor a Tendy can
change them. The head of an internal page shows the `internal` badge, as the
prototype does.

**Templates live with their role** (the lead's lean, taken): a role ships its
garden's template beside its code; the daemon hands it out as that garden's
description until the garden's Tendy writes its own. Home's template ships
with Home's role. Nothing of the owner's own setup is in core.

**Checks once per part per render** (`kit-FINAL-b.md` finding 2): `held`
stops re-checking each child, since each child already draws nothing when it
is not drawable; the verdict per parsed props is memoised in `check.ts`.
Taken in slice 3, where live data starts re-rendering descriptions.

## The slices

Each ends green (types, deps, the tests it touched; from slice 3 the whole
suite, the seal bed and the page build) and is looked at beside the
prototype at 1440 and 380, light and dark.

| # | Issue | Blocked by |
| --- | --- | --- |
| 1 | [Frame parts in the kit](issues/01-frame-parts.md) | |
| 2 | [Talk and Settings as kit parts](issues/02-talk-and-settings.md) | 1 |
| 3 | [The app reads descriptions and sends presses](issues/03-descriptions-in-the-app.md) | 2 |
| 4 | [Home and a lead's garden from templates](issues/04-templates.md) | 3 |
| 5 | [The old drawing retires](issues/05-old-drawing-retires.md) | 4 |
| 6 | [Phone width](issues/06-phone-width.md) | 3 |

## The owner's to decide (with my lean)

1. **Tabs and panes go.** One frame shows one garden; side-by-side panes,
   tabs and their keys (split, focus pane, close tab, step tabs) are things a
   person can do today. Lean: drop panes and tabs, keep "Open in a new
   window" as a press in a garden's Head so two gardens can still sit side by
   side. Slice 5 waits for this ruling before removing them.
2. **A second action for the page** (`@Go`) so a description could navigate
   by itself. Lean: no; navigation stays in Tend's own live parts (K1 keeps
   one action).
3. **The rail** (sidebar folded to glyphs). Lean: no rail; the sidebar is
   open or hidden, so no press ever shows a glyph without its word.
4. **Seated or standing Tendy in the bar.** Lean: seated (66 px), the
   prototype's default.
5. **A garden that writes no Shell carries on with its parent's.** Lean: yes;
   a Tendy's description is the garden's body, the frame is Tend's.
6. **The kit page in the installed app** (K17, still open). Lean: keep it,
   opened from the sidebar foot.
