# The render layer made plain: one plan from two maps

Merged from two independent maps of `brian/frame-joined` at `a7e2906abe`:
`render-MAP-a.md` and `render-MAP-b.md` (same folder; every claim there has
a file and line). Where they disagreed the choice and its reason are below.
Judged by `module-design` and `deep-restructure`
(`~/.pi/agent/skills/`), and by what `ogidoc map apps/app/src` shows.

## The rule

The owner's words: "The ui layer is always openui, even if is not on the
user or agent to control."

**Which parts make up a screen is always a description. A part may be as
deep as it needs inside.** Descriptions Tend ships are fixed: app
constants, kept in no garden's document, written by no tool.

Acceptable as ruled: one part with a deep React inside (talk, terminal,
fallback map canvas, a Tendy's drawn page); tabs and split panes as the
inside of one `Outlet()`.

## What both maps found (agreed)

1. `Description` takes text and one hook. About fifteen contexts carry the
   rest; the stack is hand-built in four or five places (page, overlay,
   kit page, test support) and four contexts fall back silently (`Acting`,
   `Surfacing`, `CoveredIn`, `Arranging`).
2. A press has four routes: `live.act`; the `Acting` context (default does
   nothing); a raw daemon call through `PressCallContext`; `onDo` →
   `gardens.press`.
3. The 19-box cycle is mostly part drawings importing `regions/` and
   `board/` (14–15 of the 33 closing imports). The new parts stand on the
   old renderer.
4. `Panel` in `shell/shell.tsx:107-174` is a React screen router: it picks
   between a described garden, five React pages and the old board.
   Settings, Health, the archive and Start a Tendy arrange sections in JSX
   and borrow part drawings as plain components (`TabsFace`, `PageHead`,
   `FieldRow`, `ComboboxFace`, `PressButton`).
5. `garden-app.tsx` is a second composition root (binds nine contexts,
   builds real adapters, routes about 25 acts, hosts four dialogs and five
   whole-page states).
6. Names: "kit" means three things, "shell" four or five, "reach" three or
   four, "board" three, "page" four. `board/` and `regions/` are one
   concept. `frame/` and `descriptions/frame-state` are one concept.
7. Home is its own `Subject` kind in the protocol
   (`packages/protocol/src/view.ts:54`); the app branches on it in 12–15
   places.
8. `frame/reach.ts` finds the garden with a global `document.querySelector`.

Found by one map, checked by the lead:
- (A) The page's test fixture has `descriptions: []`
  (`packages/view/src/fake.ts:237`). Of 159 cases in `garden-app.test.tsx`
  only a handful hand a garden a description, so most page-level tests
  draw gardens through the old board drawing, not through a description.
- (B) Real things are built in leaves: `settings-page.tsx:256-266`,
  `garden-app.tsx:634-636,670`.

## Target layout

```
apps/app/src/
  main.tsx        the one composition root: world ports, client, which window
  page/           the app's one host: daemon state → which shipped description is up
    page.tsx      draws <Surface>; no layout JSX
    acts.ts       one Act → daemon call map
  render/         the only route to the screen (was descriptions/)
    surface.tsx   Description + ONE required ports value (live, act, seats,
                  offered, place, words, timers, …); no context defaults
    drawn.tsx     the registry: part name → drawing
    parts/<part>/ one drawing per kit part; a deep part's inside lives beside it
  shipped/        descriptions Tend ships, fixed, one file per screen:
                  frame, settings, health, archive, start, garden-tail, …
  workspace/      tabs, panes, layout, keys, focus moves: the Outlet's inside
                  (was shell/ + screen/ + frame/reach.ts)
  primitives/     React primitives (was the app's kit/); used by render/ and by
                  deep insides, never by page/ or shipped/
  talk/ terminal/ transcript/ composer/ …   deep insides, imported only by their part
```

Names chosen over the alternatives: `shipped/` not `screens/` (there is a
`screen/` that measures the viewport, and "ships" is the owner's word);
`primitives/` not `faces/` (there is a `face/` that draws the Tendy).

How it shows:
- The listing names every screen Tend ships, in `shipped/`.
- On the map: `page → render` is the only arrow from the host into
  drawing; nothing but `render/drawn.tsx` reaches `render/parts/**`;
  `page` and `shipped` reach no `primitives`; `render` reaches no old
  drawing; `workspace` reaches no `board`; the 19-box cycle is gone.
- The gate: rules beside the OpenUI rule in
  `tooling/check-boundaries.ts`, run by `bun run check-deps`, that fail
  when (1) a file outside `render/` imports a part drawing, (2) `render/`
  imports the old drawing, (3) the host or a shipped description imports a
  primitive or a screen's folder, (4) a deep inside is imported by
  anything but its part. They land first, written against today's folder
  names, with today's violations listed; the list may only shrink and
  ends empty.

## Slices

Each: baseline green, tests first on today's code, restructure with those
tests unedited, independent review, checkpoint commit. Halt on a broken
base. Nothing pushed without the owner's word.

| # | Slice | Tests written first | Why here |
|---|---|---|---|
| 0 | Baseline and the gate as a list that may only shrink | the gate's own cases in `check-boundaries.test.ts` | stops new leaks while the rest moves |
| 1 | One route for a press: `PressCallContext`, the `Acting` default and `Surfacing`'s default go; region presses and the repository line become acts | a page test that presses a region button and sees `boards.press` on the fake client; part tests that see the act | removes the one raw client inside the render layer; fixes the port's shape before slice 2 (B's order; A had the port first) |
| 2 | One required render port: `Surface({text, ports})`; kit page, overlay and test support build theirs through one function | `drawnFrom`/`drawnLive` rebuilt on it; part tests unedited | every later slice draws through it |
| 3 | Cut parts → `regions/`/`board/`: region bodies, `RENDERS` entries, press cards, lines into their parts; `RoleChip` into primitives | the `regions/*.test.tsx` cases restated as part tests | the noisiest knot; unblocks retiring the old drawing |
| 4 | Fixtures carry descriptions; `shipped/` exists and holds the frame | `data-board*`/`data-region` selectors restated as role and text queries that pass on both routes | page tests must prove the description route before screens move onto it (A's finding) |
| 5 | Shipped screens, smallest first: Health → the archive → Start a Tendy → Settings | for each, a page test that opens it from the frame and asserts words and calls; the component tests retire once it passes on old and new | needs 1–2 or every new part takes the client as a prop again; Settings last (34 files, 4,602 lines) |
| 6 | The Outlet only places: `Panel` stops choosing; each tab kind maps to a shipped description or the garden's own | the existing pane and tab page tests | ends the React screen router |
| 7 | Names and pass-throughs: `descriptions→render`, app `kit→primitives`, `shell+screen+frame/reach→workspace`, `reach/→` a name about machines; drop forwarded props; the gate's list is empty | none new; suites unedited | renames last, as the skill says |
| 8 | Dialogs and whole-page states as shipped descriptions (Rename, Next, Jump; daemon down, connecting, first run, Home elsewhere) | existing page cases, unedited | owner's call on scope |
| 9 | Keys move between stops parts register; no DOM query | `frame/hints.test.tsx` and the keyboard page cases | independent |
| 10 | Overlay window and the phone's pairing screens as shipped descriptions | their app tests | owner's call on scope |
| 11 | Home is the root garden inside the app, resolved once | Home page cases, unedited | protocol change is separate and the owner's call |

Slice 6 also owns (review 3, findings 1 and 2):
- `descriptions/region-kinds/` is `regions/` under a new name (9 files, no index, callers import 6 of them directly, the gate's drawings rule does not cover it, `RepositoryLine` is used only by the board). When slice 6 deletes the old garden layout code, each kind becomes its part's own inside or the folder gets one interface the gate covers, and what only the board used is deleted with the board.
- `InADescription` (no conversation, grid, 0) is deleted with `Arranging` and `FootRoom` in the same slice.

## Kept as it is (behaviour a person or a review relies on)

- The tail that draws `Asks`, `Proposals` and `Regions` when a Tendy's
  description leaves them out stays automatic: it is the review fix that
  stops a description dropping the person's decisions. Its text moves to
  `shipped/garden-tail.ts`; the rule stays in one place.
- A Tendy's own description gets inert talk, Stop and Theme seats.
- The phone's Settings shows only "This phone".
- The kit tab, own windows, split panes, the overlay, the phone's pairing.
- React state for what is open (tabs, toast, which dialog) stays in the
  host; a description says which parts, not what is open.
- Stored garden descriptions are not migrated.

## Navigation is kept whole (the owner asked, 27 November)

"Are we loosing navigation because of it? I want to keep it." No. A
description says which parts make up a screen; it never holds where the
person is. Tabs, split panes, stepping into a garden in place, Back and
Forward, the sidebar tree, the Path, Jump, "Next that needs you", Out,
own windows and every key stay, with their state in the host and their
logic in `workspace/`. Each slice runs the navigation tests unedited
(`shell/layout.test.ts`, `move.test.ts`, `tree.test.ts`, `tabs`,
`frame/next.test.ts`, `frame/hints.test.tsx`, the pane and keyboard cases
in `garden-app.test.tsx`); a slice that needs to edit one stops and asks.

## The owner's rulings (27 November)

1. Scope: slices 0–7 before main, 8–11 after ("ok with you lean").
2. The old garden layout code (`board/` `GardenBoard`, the region grid):
   to be deleted in slice 6. He asked "I will not be able to draw, but the
   agent can, correct?" Answered: a Tendy can always write its own
   garden's description and still draws its canvas page; the person
   comments on it and keeps or drops layout proposals, as today; the fixed
   fallback only shows while a Tendy has written none. No shipped role
   reaches the old code any more (`packages/tend/src/starts.ts:106`).
   Shown the two Homes side by side, he ruled: "That's ok, can be deleted."
3. Dialogs, whole-page states, the overlay window and the phone's pairing
   screens count as screens Tend ships ("they count"): slices 8 and 10.
4. Home: resolved once inside the app; the wire keeps its kind ("agree").
5. The mid-width layout does not pin Home on the left ("no"). Chosen: the
   "beside" layout goes; a wide tablet draws one pane inside the frame,
   whose own sidebar already lists the gardens. Done with slice 11.

## From OpenUI's own examples (the owner's links, 27 November)

Read by an agent; notes with sources in `openui-RESOURCES.md`. Everything
worth taking is already in `react-lang` 1.2.0, which is pinned: no new
dependency.

- **A form is one press (slice 5, Start a Tendy).** The ShadCN example's
  `Form` part names the form; each field writes to the renderer's own
  field store (`useSetFieldValue`); the submit press calls
  `triggerAction` and the host's `onAction` receives every field at once
  in `event.formState`. No `$variable` in the text. Before building on
  it: pin `formState`'s shape in `openui-facts.test.tsx` (the docs call
  it opaque) and give secret fields a rule, since a typed key would
  travel in it.
- **One press route (slice 1).** One `onAction` that handles the kinds it
  knows, as `pressedIn` already does.
- **One check over every shipped description (slices 4 and 5).** A test
  that every constant in `shipped/` passes `problemsIn`.
- **Live data stays on `LiveData`, required (slice 2).** OpenUI's `Query`
  does not ask again when the app's data changes
  (`openui-facts.test.tsx:99`).
- **Not taken:** Autofix (a hosted service that receives the whole
  conversation and needs a new package; refusal at write already sends
  the problems back to the Tendy), the Pi harness bridge, OpenUI Cloud and
  its dashboard library. No example ships fixed OpenUI text of its own, so
  `shipped/` has no prior art and nothing argues against it.
