# 05 · Dioxus, done right: a reliable UI before we judge the framework

Status: ready-for-agent
Created: 2026-11-05

## Why
Brian, 2026-11-05: "the challenge on the rust one are ui … it is just hard to get a good
reliable ui." The engine isn't the cause: `dioxus/desktop` draws through wry, which is
WKWebView on macOS, as Tauri did. What the app's code shows at 1bfcdd951:

- **Primitives barely used.** `dioxus-primitives` appears in 2 places: one
  `dropdown_menu` and the toasts. The pinned rev ships dialog, alert_dialog, popover,
  tooltip, hover_card, dropdown_menu, context_menu, menubar, select, combobox, listbox,
  tabs, scroll_area, virtual_list, drag_and_drop_list, portal and more. The palette,
  the New garden dialog, the three-dots menus and the tooltip are hand-built.
- **JS crept back.** `windows/tip.js` (one tooltip listener on the body),
  `windows/keys.js` (a capture listener that re-dispatches keys lost to the body), and
  10 `document::eval` sites. Some, like caret, scroll and measure, have a Rust API in
  `onmounted`/`MountedData`.
- **Context instead of props.** 166 `use_context` calls against 80 signals. Outside
  the root, `code_tendy.rs`, `windows/view.rs`, `composer.rs`, `settings/home.rs`,
  `header.rs` and `ask.rs` each read 6-8.
- **No browser-level UI tests.** The app's 48 test files are VirtualDom tests. The
  WebKit lane and axe suite planned as module A3 exist only in `spikes/`. Nothing
  checks focus, Esc, overlays or layout.
- **A slow inner loop.** Screens were checked in the real window. `dx serve` on the web
  build hot-reloads RSX in 79 ms (`00-spikes.md` §3), but it isn't the loop agents use.

This issue fixes the usage first, so the framework is judged on a fair build. The
rules are `.claude/skills/dioxus-done-right/SKILL.md`; the `dioxus-reviewer` agent
reviews every slice against them.

## How to work
- Load `dioxus-done-right` and Anthropic's `frontend-design:frontend-design` before
  every slice. Rule 7 of the first says how the second applies here: Tend's design
  system and boards are the brief, and that skill brings the craft. A slice is done
  when it works and looks right. Write a failing WebKit spec first, then
  make the change, run `/simplify`, then the `dioxus-reviewer` agent on the slice's diff,
  then fix and land on `main` (rebase, no PR).
- One widget family or one region per slice. Tick each item here with its commit.
- Removing or changing what a screen does is a question for Brian under "For Brian",
  never a silent change. Look and feel may move only towards
  `backlog/rust-rewrite/design/system/*.html`.

## What to do, in order

### 0. Baseline: where the UI bugs come from
- [x] Sort every `fix(app|windows|board|palette)` commit touching `dioxus/crates/tend-app`
      since 2026-10-20 by cause: hand-rolled widget, eval/JS, state/context, styling or
      stacking, Dioxus itself (with the issue link), or other. Write the table here.
      This is the number slice 5 is measured against.

  Baseline, 2026-11-05: 18 `fix(app|windows|board|palette)` commits touching `tend-app` since 2026-10-20. Each cause was judged from the commit's subject and its files; the diffs were not read line by line.

  | Cause | Count | Commits |
  |---|---|---|
  | Hand-rolled widget | 1 | 432021748d (grid's own arrow-key focus) |
  | eval / JS | 2 | 123564226d (page asks), 38b08b16f0 (`keys.js`, keys with no focus) |
  | State / context | 3 | 67eddbaecc (templates not reaching pickers), 465470549c (K3 review), eee209634f (entry mounts the composer) |
  | Styling or stacking | 4 | 6ee6725463, d75866caac, c8642a2401 (face over foot), 8e0a6e8d89 |
  | Dioxus itself | 0 | – |
  | Other: logic, data, build, test gate | 8 | 42845c81e0, 2b8043c74a, be2aae82d2, 41e018e33e, 96d2c48379, cba96b7835, a14166a3fc, 14b4a7dcc6 |

  10 of the 18 come from the four causes this issue removes. None comes from Dioxus itself. This sample has few overlay bugs, because most overlays had not been touched yet. Brian's first-try list (`12-first-try-feedback.md`: Esc, click-outside, the picker under `pi`) adds more of the same kind.

### 1. The test lane and the fast loop
- [x] WebKit lane in `dioxus/crates/tend-app/e2e/`: `dx bundle --web --release --features web`
      over `src/fixture.rs`, Playwright WebKit, run by path with `bun test`. Shape copied
      from the primitives' own `playwright/*.spec.ts`. axe over every catalog entry
      (A3). A spec that expects the wrong thing fails.
      (efc529754d) `bun run lane` in `e2e/`. The web build draws every entry of `view.json` at
      `/catalog`, inside a board's one region, and axe finds nothing there. axe's one finding
      was a drawn grid's empty corner header; `grid.rs` now gives it a hidden name, "Row".
      `lane.e2e.ts` has a `test.failing` spec that expects a wrong title.
- [x] Screenshot compare per region at 1280 and 390 px against its design board.
      (efc529754d) In `boards.e2e.ts`, each shot shrinks to one sample per 8 px. Only the top
      that both shots have is compared, because the board's words are not the fixture's. The
      shares are kept in `e2e/boards.json`. The threshold for "matches its board" is 0.08, and a
      region may not drift more than 0.03 past its recorded share. A `test.failing` spec checks
      the stand-up against the asks board (0.229), so the compare can fail. It is coarse:
      regions with the same chrome (a head band, then rows) can score under 0.1 against each
      other's boards. Treat a share as a ratchet, not a verdict. Today's shares (1280 / 390):
      - Top bar: 0.028.
      - Home stand-up: 0.073 / 0.034.
      - Code Tendies: 0.036 / 0.078.
      - Health foot: 0.022.
      - Payments goal: 0.020.
      - Scarves: 0.020 / 0.044.

      Off their boards today:
      - Asks, 1280 (0.194): the code Tendy's ask has an amber wash in the app and is white on the
        board. Its presses are smaller.
      - Asks, 390 (0.160): the board shows two asks and counts the rest ("2 more: …"). The app
        shows every ask in full.
      - Gardens, 390 (0.128): the app puts an end-met garden's presses under its row and the
        suggestion in a dashed card. The board has only a New garden press under the rows.
      - Plan, 1280 (0.113): Auto stands under the step name in the app and beside it on the
        board. The app's plan has a region head; the board's has none.
      - Plan, 390 (0.140): the app's rows carry a mono ticket line and "Step · word" under the
        track. The board says "dot · word · step".
      - No board drawing to compare yet: Gardens at 1280 (only single cards are drawn), and the
        health foot, the goal and the top bar at 390.
- [x] The fast loop written in `crates/tend-app/README.md`: `dx serve --platform web
      --features web` with fixtures, looked at in Playwright WebKit.
      (efc529754d) `e2e/look.ts` takes the WebKit shots at 1280 and 390 px.

### 2. Overlays and menus onto primitives, one per slice
- [x] Tooltip → `tooltip` (through `portal`); `windows/tip.js` goes.
      (a73daa5654) `kit::tip::Tip` over `tooltip`. Every press or mark that had a tip from `tip.js` now
      wears it, and `tip.js` and its injection in `shell.rs` are gone. `portal` is private (see
      Primitive gaps), so the tip escapes the strip's and the pane's clipping with CSS anchor
      positioning in `kit.css`. `Shows::WhenCut` measures in Rust.
      - `e2e/tip.e2e.ts` checks these. Hover and keyboard focus show the tip under its press after a
        rest. Esc, a press, the pointer leaving and the focus moving on take it away. A tap, and the
        focus a click gives, show none. A label that fits has no tip, and a cut one shows its words.
        A face inside a press shows one tip, outside the press's box. A split pane's head keeps room
        for its ✕. axe is clean over the bar.
      - The New tab press moved out of the tablist, because axe refused a button among the tabs.
      - A `summary` has no tip, because it must stay its `details`' first child. The grid's ⋯ becomes
        a menu in the menus slice.
      - `[data-float-face]` dropped `will-change: transform`, and the palette is centred without
        `transform`, so a tip inside either is not held to its box.
- [x] ⌘K palette → `dialog` + `combobox`/`listbox`.
      (5a749b20b7) The palette is a kit `Modal` (`kit/modal.rs`, over `dialog`) around a `Combobox` of its
      results. Highlight, arrows, Enter and a press come from the primitive, and so do the focus
      trap, Esc and a click outside. The `Modal` stays mounted while closed, so the focus goes back to
      what had it, and it keeps the board from hearing its Esc. The next slice's modals use it too.
      - `e2e/palette.e2e.ts` checks these. The jump press opens it with the focus in its search,
        which controls its listbox, and axe is clean. Tab stays inside. Esc closes it and the focus
        is back on the jump press, and a click outside closes it. Typing narrows the results,
        ArrowDown highlights the first as the active descendant, and Enter opens it.
        Enter on the jump press opens it and chooses nothing. Until the arrows move, the first
        result shows as the one Enter does. The jump press pressed while it is open leaves it open.
      - The jump press focuses itself when pressed, as WebKit does not, so the trap has it to give
        back. It opens on Enter's `keyup`, so that Enter does not reach the search.
      - The sheet marks the first result while nothing is highlighted, as the board draws it (the
        primitive cannot highlight it; see Primitive gaps).
      - VirtualDom tests draw the palette through `render_settled_in`, since the dialog and the
        combobox draw over the renders after their effects run. Its `settle` fails a page that is
        still changing after 64 renders.
      - Left: a screenshot of the palette against `04-menus-feedback.html`. The palette already
        differs from its board: the kinds are words, not groups; the empty state says "Nothing
        matches", not the board's two lines; and at 390 px a garden's name wraps under its tile.
- [x] New garden → `dialog`; every other modal the same way.
      (255015301a) New garden is a `dialog`. Delete garden and the Safety switch's confirm are
      `alertdialog`s, which Esc closes and a click outside does not. Pair another phone is a
      `dialog`. All four are on the kit `Modal`, which draws each one's title, and its description
      where it has one, through the primitive. The scrim and the card are
      `[data-modal-root=dialog]` and `[data-modal=dialog]`.
      - The kit's `use_opener` gives the press that opens a modal the focus as it is pressed, so the
        trap hands it back. The jump press, New garden, Delete garden, Pair another phone and the
        Safety presses use it.
      - New garden reads its defaults before it opens, so its form is there when the trap places the
        focus. Pair another phone keeps one tree as its invitation arrives, so Close keeps the focus.
        `autofocus` is gone from all four: the trap focuses the first field, and an autofocused one
        would become what it hands the focus back to.
      - `e2e/modals.e2e.ts` checks these. New garden opens with the focus on its name, axe is clean,
        and Tab and Shift+Tab stay inside. Esc, the scrim and Cancel close it, and the focus is back
        on New garden. Delete garden is an `alertdialog` described by what goes, with the focus on
        Keep it, and axe is clean. A click outside leaves it open; Esc closes it, and the focus is
        back on Delete garden.
      - Left: no WebKit spec for the Safety confirm or for pairing. The web fixture has no garden
        that carries another, and no `PhoneDoor`. A fixture whose settings read and invitation
        resolve after a timer would also pin the two focus fixes above.
- [x] Three-dots and header menus (`header.rs`, `grid.rs`, `goal.rs`) → `dropdown_menu`.
      (afb06a79c6) One kit `Menu` (`kit/menu.rs`, over `dropdown_menu`) draws the agent header's ⋯ and the
      plan grid's row ⋯, which was a hand-rolled `details`. `goal.rs` has no menu: Delete garden is a
      press that opens its `alertdialog`.
      - The ⋯ is a `button` with `aria-haspopup=menu`, named "More for …" and wearing that as its tip.
        Its rows are a `menu` of `menuitem`s. The scarf and the pin are `group`s of `menuitemradio`s
        with `aria-checked`, with a rule between sections.
      - ArrowDown on the ⋯ opens it. Esc, a pick or Tab closes it, and so does a click outside. Esc
        and a pick give the focus back to the ⋯. Nothing under it hears its keys: the board no longer
        rises on that Esc, and the grid's tab stop stays put while the arrows walk the menu.
      - The rows stand under the ⋯ in the menu layer by anchor positioning, as the tip does, so the
        grid's sticky first column no longer cuts them off. A row whose menu is open stands over the
        rows after it (`shortcut:` in `regions.css`, until menus draw in the top layer).
      - A row menu's press goes to the daemon through `press.rs`'s `use_presses`, which `ShowPress`
        uses too. A refusal says why on its own line under the row's title, and the ⋯ stays where it
        was. A press still waiting on the daemon keeps the menu open to the keys but takes no pick.
      - Rename from the menu puts the focus in the name field.
      - The web fixture has a `SessionVerbs`: a made-up host that runs every agent, unpinned, with one
        ladder, and refuses every press. So the header's menu draws in a browser.
      - `e2e/menus.e2e.ts` checks these on both menus:
        - the ⋯'s role and state, and the rows' roles and groups, with axe;
        - the arrows and Enter walking the menu, with the grid's own tab stop staying put;
        - Esc closing it from a row and from the ⋯, and a click outside closing it;
        - a press's refusal, with the ⋯ staying put, and Rename taking the focus.
      - Left:
        - The kit menu's look is still in `regions.css`; its place is in `kit.css`.
        - Three widgets each stop the board's Esc their own way: `Modal`, `Menu` and the floating
          Tendy.
        - No screenshot compares an open menu with `04-menus-feedback`.
        - Board 04 draws a refusal as a toast that stands until dismissed. The app has no toast yet,
          so the row says it.
- [ ] Esc and a click outside close every modal, popover and ⌘K. This was row 4 of `12-first-try-feedback.md`; it comes free once each overlay is on its primitive.
      (1a130c4a83, the spec) `e2e/overlays.e2e.ts` opens every overlay and closes it with Esc, the focus
      back on what opened it and the board still open, then with a click outside. It covers the
      palette, New garden, Pair another phone, a plan row's menu, an agent's menu, the floating Tendy
      chat and the composer's / and @ menu. `modals.e2e.ts` covers Delete garden.
      - Open until item 8: the floating Tendy chat does not close on a click outside
        (`test.failing`).
      - Closed (28fa9e11ed): the web fixture's composer dropped every key typed into it. The composer's
        caret script reported the caret from an `input` listener on the textarea itself. dioxus-web
        handles an event in its root listener and renders in a microtask, so the report reached Rust
        first, in the checkpoint after the target-phase listener. `caret.set` drew the composer with
        the words from before the input, and `value` is a volatile attribute, so the textarea was
        written back to empty before the root listener read it. Nothing mounted again; the pane's
        `onfocusin` was not involved. The input-time report now waits a task. The desktop app does not
        show it: its events and the script's reports travel over IPC, and a driven window kept every
        key typed 15 ms apart on the build before the fix. `overlays.e2e.ts` checks that the composer
        keeps typed and filled words, and the / menu and the @ menu, which only the input-time report
        opens after a fill, close on Esc.
      - Open: the Safety confirm has no WebKit spec, because the fixture has no garden that carries
        another.
      - The click outside lands on a fixed point, the empty end of the breadcrumb strip at 1280 px.
- [ ] The program and model picker behind the composer's `pi` chip → `dropdown_menu` (row 12 of `12`).
      Built and held back, not on main: the local ref `refs/wip/05-chip` in this slice's worktree
      holds it. The kit `Menu` opens from a chip, the chip lists its scarf's ladder and the ladders
      it can be pinned to, a pick presses `Verb::Pin`, and `e2e/chip.e2e.ts` checks it. Its review
      found blockers:
      - It is not what its board draws. `06-programs-files#program-and-model-menu` draws a ghost
        press with the program's mark, "Frontier A · high" and a chevron, and models grouped under
        their programs, with a row that cannot be picked saying why.
      - It offers ladders, because a pin is the only switch the Rust daemon serves. That is a
        question for Brian, below.
      - It reads `sessions.hosting` once itself, so it can tick the wrong row. It should take the
        reading `ShowHeader` already polls, as a prop. Its Unpin row has a second name ("Its scarf's
        ladder", where the header says "Not pinned").
      - A pick shows nothing while it waits, and its task dies with the chip when the program
        relaunches.
- [ ] One kit drag widget for the three hand-rolled seams: the pane seam, the board seam and the Tendy chat's corner grip (first-try-a's reviewer). Fix the grip's `separator` role while doing it.
- [ ] Every remaining focus trap, popover or floating panel → its primitive. List each
      one here as it is found.

### 3. Focus, keys and eval in Rust
- [ ] Find why focus lands on the body (a press that unmounts while focused). Fix it at
      that press, so focus goes back to the pane or the trigger; then `windows/keys.js`
      goes.
- [ ] Scroll to asks (`bar.rs`) and measure (`page.rs`) move to `onmounted`/`MountedData`. The
      caret (`composer.rs`) cannot: no Rust API reads or sets a textarea's selection, so its script
      stays, with its `// eval:` line.
- [ ] Each remaining eval site carries its `// eval: <why>` line.

### 4. Views pure over their View
- [ ] Every catalog component outside the root gets its data as props; `use_context`
      stays only for root services and the press driver. Go one file at a time, starting
      with the six listed under Why.
- [ ] From first-try-b (f14b0fbace):
  - the per-scarf `Owned` settings read `use_templates()` through context;
  - the fence table's signal in `settings/models.rs` goes stale when a new view arrives;
  - `page_of` hard-codes the page names the template already holds;
  - each agent row (`WearerRow`) fetches its own transcript. The last line belongs in the session data, which needs a daemon field; it is queued for the daemon slot.
  - Upkeep's Log groups and Reports read the daemon from inside the region (`use_read_every`), so their heads draw no count where `14-code-tendy` draws one ("Log groups 1", "Reports 2"): a head's count reads the boards' `Data`, and neither read is in it. Reading both into `Data` on every pass would read every linked machine each second for a board nobody shows; read them only while a pane shows Upkeep's board, then hand the region its rows and the head its count. Both also name machines by the daemon's id ("local") where the board writes "This Mac", as Storage does: one display name per machine, resolved once, for the three.
- [ ] No `use_effect` writes what it reads; derived state is `use_memo`; every `for`
      in `rsx!` has a stable `key:`.

### 5. Styling and stacking
- [ ] One layer scale for `z-index` as tokens; no bare numbers; overlays use `portal`.
- [ ] Literal colours and sizes in `regions.css`, `catalog.css` and `windows.css` move
      to tokens or utilities.

### 6. Judge Dioxus
- [ ] Re-run slice 0's sort over the fixes made after slice 2 landed, and write it next
      to the baseline. List every "Primitive gap" found along the way. Bring both to
      Brian with the decision below.

## When we stop and switch the UI to React

<!-- TODO(Brian): write the exit criterion, 5–10 lines. This is the line that decides
     between staying on Dioxus and option 2 (the TS renderer/kit in the same webview,
     on the Rust daemon). Things to weigh:
     - Which measure counts: share of UI fixes whose cause is "Dioxus itself", fixes per
       screen per week, how often a fix comes back, or how long one screen takes to
       match its design board?
     - A hard gate, e.g. "a primitive we need cannot be made to pass its WebKit spec",
       or only a trend over N slices?
     - When to look: after slice 2 (overlays only), or after slice 4 (state too)?
     A strict line gives a quick answer but may judge Dioxus before the usage is fixed;
     a loose one risks another month of polish. -->

## Primitive gaps
(Each with its smallest repro spec.)

None of these is WebKit misbehaving; each is the pinned primitives' API at 9a75825.

- **`portal` is private.** Only `toast` uses it (`lib.rs:40`, `mod portal;`), so `tooltip`,
  `popover` and `hover_card` draw their content in place. An ancestor with `overflow` clips it, and
  one with a `transform`, `will-change: transform` or `filter` holds a `position: fixed` content
  inside its box. Smallest repro:
  `div { style: "will-change: transform; width: 52px; overflow: hidden", Tooltip { TooltipTrigger { "x" } TooltipContent { style: "position: fixed", "a long tip" } } }`
  The tip wraps to 52 px and is cut off. The kit gets out of the clipping with anchor positioning.
  The fix belongs upstream: a public `portal`, or a `TooltipContent` that portals.
- **`TooltipTrigger`'s `as` gives the press `tabindex="0"`, an `id`, and its own `onfocus` and
  `onblur`.** Merged into a `DropdownMenuTrigger`, they replace the menu's id and the blur that closes
  it. The kit drops those four and follows the focus with `focusin` and `focusout`. It also has to
  ignore a tap, because the primitive opens on the emulated `mouseenter` that follows one.
- **`Tooltip` wraps its trigger in a `div`.** Every `+`, `>` and ARIA owner around a tipped press
  has to allow for that `div`: the crumbs, the tab strip, the pane's ✕, and the scarf row at 390 px.
  The kit gives the `div` `display: contents`.
- **`combobox` highlights nothing after a keystroke, and Enter with nothing highlighted does
  nothing.** `ComboboxInput`'s `oninput` clears the focus, and its Enter stops propagating whether or
  not it chose. Its initial focus is `pub(crate)`. The palette has always opened the first result on
  Enter, so its search chooses the first on the Enter's `keyup` when the key chose nothing. Smallest
  repro: `Combobox::<usize> { ComboboxInput {} ComboboxList { ComboboxOption::<usize> { index: 0,
  value: 0, "a" } } }`; type "a", press Enter, and nothing is chosen. The fix belongs upstream: an
  option to highlight the first match as the query changes.
- **`dialog` gives the focus back only when `open` turns false while it is mounted.** focus-trap.js
  restores the focus in `remove()`, which the content's effect calls on close. A dialog unmounted
  while open leaves the focus on the body. The kit's `Modal` stays mounted and takes `open`.
- **`dialog`'s focus trap places the focus once, as it opens.** focus-trap.js focuses the first
  focusable element in its constructor, which the content's effect runs when `open` turns true.
  Content that draws later, or replaces the focused element, never gets the focus, and the
  dialog's outside dismiss on `focusin` then closes it on the next Tab. Smallest repro:
  `DialogRoot { open: true, DialogContent { Late {} } }`, where `Late` draws a `button` only after
  a `use_resource` that sleeps 100 ms. The focus stays outside, and one Tab closes the dialog. The
  kit's modals draw their content before they open and keep its presses in one tree.
- **`DialogContent` and `AlertDialogContent` always point `aria-describedby` at the description's
  id**, even with no description drawn. A modal with nothing to describe names an element that is
  not there.
- **`DialogContent`, `Combobox` and `ComboboxInput` take no event handlers.** Their `GlobalAttributes`
  carry none, so the `Modal` stops Esc on a `div` inside its content and the palette's Enter
  fallback sits on a `div` around the input. The kit gives the `Modal`'s `div` `display: contents`.
- **`dropdown_menu` draws a `listbox` of `option`s, and its trigger says `aria-haspopup=listbox`.** A
  menu button's rows are a `menu` of `menuitem`s. The kit sets `role` on the content and the items,
  and `aria-haspopup=menu` on the trigger, through their attributes. Smallest repro:
  `DropdownMenu { DropdownMenuTrigger { "⋯" } DropdownMenuContent { DropdownMenuItem::<u8> { index: 0usize, value: 0, "Rest" } } }`.
  Open it, and `getByRole('menu')` finds nothing.
- **`dropdown_menu` lets every key it handles reach what is under it.** Its root handles Esc, the
  arrows, Home, End and Enter with `prevent_default` only. So a board that rises on Esc rises, and a
  grid around a row's ⋯ moves its own cell on the arrows that walk the menu. The kit closes the menu
  on Esc itself, in an element inside the trigger and the content that hears it before the root (it
  holds `open`). It stops the walking keys in one around the root that hears them after. Smallest
  repro: the repro above inside `div { onkeydown: move |_| heard.set(true) }`. Open it, press
  ArrowDown or Esc, and `heard` is true.
- **ArrowDown on a closed `dropdown_menu` trigger does not open it.** The root moves the focus to the
  next row, and there is none while it is closed. The kit opens it on ArrowDown. Smallest repro: the
  repro above. Focus the trigger, press ArrowDown, and nothing opens.
- **`dropdown_menu` leaves the focus on the body after Esc or a pick from a row.** The rows unmount
  with the focused one, and the primitive never gives the focus back to its trigger. The trigger's
  only handle on its element is its own `onmounted`, and an element calls one listener per event. So
  the kit wraps that listener with one that also keeps the element (`also_mounted`), then focuses it.
  Smallest repro: open the repro above, then press ArrowDown and Esc. `document.activeElement` is the
  body.
- **The menu's rows are `position: fixed` in `kit.css`, anchored to the ⋯, because `portal` is
  private** (the tip's gap above). An ancestor with a `transform` or `filter` would still hold them,
  and the grid's sticky row heads need a `:has` rule to stand the open row over the next. Both go
  once a public `portal`, or the top layer, draws the rows.
- **`dropdown_menu` keeps the row it had focused across a close.** Opened again, ArrowDown moves on
  from the row focused when it closed, not from the first. Smallest repro: open the repro above,
  press ArrowDown, then Esc. Open it again and press ArrowDown, and the focus is on the second row.

## For Brian
(Questions go here; the work doesn't wait on them.)

- **Tips on macOS before 26.** The tip is placed with CSS anchor positioning, which WebKit has had
  only since Safari 26. The bundle says `LSMinimumSystemVersion` 13.0. On an older WebKit, tips do
  not show; each press keeps its name. Should the minimum move to 26, or should tips get a second way
  to be placed?
- **Tips are a little slower and quieter than `tip.js` was.**
  - `tip.js` showed the next tip at once if one had closed in the last 300 ms. Now every tip waits
    450 ms.
  - Esc closes a tip only while its press has the focus. A tip shown by hovering stays until the
    pointer leaves. `tip.js` closed it on any key, and doing that again would take a listener on
    `document`.
  - Keep both as they are now?
- **The jump press, pressed while the palette is open, leaves it open, and the words typed may
  go.** Its press begins outside the palette, which closes it, and then the press opens it again.
  It used to close it. Keep this, or have the press close an open palette?
- **What should the composer's chip switch?** Row 12 and board 06 draw a program and model picker
  for one conversation. The only switch a person can press on today's wire is a pin to a ladder
  (`sessions.pin`). The Rust daemon does not serve `sessions.configure`, which would set one model.
  - (a) The daemon serves `sessions.configure` first, and the chip is built as board 06 draws it.
  - (b) The chip ships ladders now, drawn first on 06 as an interim. It repeats the header ⋯'s Pin.
  - (c) The chip stays a plain fact until (a); the header's Pin already switches.
  A pin also moves the agent only at its next idle. How should the chip show a switch that has not
  happened yet?
  - **Ruled (a), Brian, 2026-11-09:** "this should work just like the react verison". The daemon serves `sessions.configure` first. The chip then works exactly as in the TS app: the same picker, models per program, and the same way of showing a switch that hasn't happened yet. The TS composer is the behaviour reference, and board 06 sets the look.
