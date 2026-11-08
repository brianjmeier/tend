# 05 · Dioxus, done right: a reliable UI before we judge the framework

Status: ready-for-agent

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
- [ ] WebKit lane in `dioxus/crates/tend-app/e2e/`: `dx bundle --web --release --features web`
      over `src/fixture.rs`, Playwright WebKit, run by path with `bun test`. Shape copied
      from the primitives' own `playwright/*.spec.ts`. axe over every catalog entry
      (A3). A spec that expects the wrong thing fails.
- [ ] Screenshot compare per region at 1280 and 390 px against its design board.
- [ ] The fast loop written in `crates/tend-app/README.md`: `dx serve --platform web
      --features web` with fixtures, looked at in Playwright WebKit.

### 2. Overlays and menus onto primitives, one per slice
- [ ] Tooltip → `tooltip` (through `portal`); `windows/tip.js` goes.
- [ ] ⌘K palette → `dialog` + `combobox`/`listbox`.
- [ ] New garden → `dialog`; every other modal the same way.
- [ ] Three-dots and header menus (`header.rs`, `grid.rs`, `goal.rs`) → `dropdown_menu`.
- [ ] Esc and a click outside close every modal, popover and ⌘K. This was row 4 of `12-first-try-feedback.md`; it comes free once each overlay is on its primitive.
- [ ] The program and model picker behind the composer's `pi` chip → `dropdown_menu` (row 12 of `12`).
- [ ] One kit drag widget for the three hand-rolled seams: the pane seam, the board seam and the Tendy chat's corner grip (first-try-a's reviewer). Fix the grip's `separator` role while doing it.
- [ ] Every remaining focus trap, popover or floating panel → its primitive. List each
      one here as it is found.

### 3. Focus, keys and eval in Rust
- [ ] Find why focus lands on the body (a press that unmounts while focused). Fix it at
      that press, so focus goes back to the pane or the trigger; then `windows/keys.js`
      goes.
- [ ] Caret (`composer.rs`), scroll to asks (`bar.rs`) and measure (`page.rs`) move to
      `onmounted`/`MountedData`.
- [ ] Each remaining eval site carries its `// eval: <why>` line.

### 4. Views pure over their View
- [ ] Every catalog component outside the root gets its data as props; `use_context`
      stays only for root services and the press driver. Go one file at a time, starting
      with the six listed under Why.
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
(Each with its smallest repro spec. None yet.)

## For Brian
(Questions go here; the work doesn't wait on them.)
