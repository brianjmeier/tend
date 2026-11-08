---
name: dioxus-done-right
description: How Tend's Dioxus 0.7 app is built so its UI is reliable and good - primitives for every interactive widget, views pure over their View, Rust in place of eval and hand-written JS, a fast loop on the web build, a WebKit test for every interactive component, and Anthropic's frontend-design craft inside Tend's own design system. Use whenever you write, change, fix or review code under dioxus/crates/tend-app (or any Dioxus UI in this repo), and when a UI bug in the Rust app needs a fix.
---

# Dioxus, done right

The Rust app draws in WKWebView on macOS (`dioxus/desktop` is wry), exactly as Tauri
did. The engine is not where its unreliability comes from. These are where it comes from:
widgets built by hand where a tested primitive exists, JS reached through `eval`,
components that read implicit context, a slow visual loop, and no browser-level test of
any interactive component. Each rule below removes one of those.

Pinned: Dioxus `=0.7.10`, `dioxus-primitives` at rev `9a758255`
(source and its Playwright specs: `~/.cargo/git/checkouts/dioxus-components-*/9a75825/`).
Do not bump either inside a UI slice.

## 1. Every interactive widget is a primitive

If it opens, floats, traps focus, takes arrow keys or closes on Esc, it is a
`dioxus-primitives` component, styled by us. Never hand-roll one.

| Need | Primitive | Replaces today |
|---|---|---|
| Hover/focus tip | `tooltip` | `src/windows/tip.js` (body-level listener) |
| ⌘K palette | `dialog` + `combobox` (or `listbox`) | `src/palette/mod.rs` |
| New garden and any modal | `dialog` / `alert_dialog` | `src/catalog/new_garden.rs` |
| Three-dots and header menus | `dropdown_menu` | menus in `catalog/header.rs`, `grid.rs`, `goal.rs` |
| Right-click menus | `context_menu` | – |
| Floating panels | `popover`, `hover_card` | – |
| Choices | `select`, `radio_group`, `switch`, `checkbox`, `toggle_group` | ad-hoc buttons |
| Long lists | `virtual_list`, `scroll_area` | – |
| Reorder | `drag_and_drop_list` | – |
| Anything rendered outside its parent (overlays) | `portal` | `z-index` fights |

- Before building any interactive thing, list `primitives/src/` at the pinned rev. If a
  primitive fits, use it, even when it is less convenient than ten lines of your own.
- If none fits, the widget is built once in `src/kit/` (one module per widget) with its
  WebKit spec (rule 5), and every caller uses that one. A second hand-rolled copy is a
  finding.
- A primitive that misbehaves in WebKit gets a minimal repro spec and a note in
  `backlog/rust-rewrite/issues/05-dioxus-done-right.md` ("Primitive gaps"). Never patch
  around it with a listener on `document`.

## 2. A view is pure over its View

`tend-view::fill` already turns daemon data into one `View` per region. Keep that
boundary:

- A catalog component takes its `View` (or a part of it) as props and renders it. It
  does not reach the client, the clock or the daemon. Presses go up as `EventHandler`s,
  or through the one press driver (`press::run`).
- `use_context` is for services provided once at the root (`desktop.rs`): the client,
  the clock, the window id, the theme. View data never travels through context. If a
  component needs to know something, it is a prop. A new `use_context` outside the
  root and the press driver is a finding.
- Derived values are `use_memo`, never a signal written from a `use_effect`. An effect
  that reads and writes the same signal is a loop: refuse it.
- Never write a signal while rendering.
- Async work is `use_resource` (it has a value) or `spawn` inside an event handler
  (it does work). `spawn` in the component body is a finding. A task outlives its
  component only through the root's owned services.
- Every `for` in `rsx!` gives each item a stable `key:` from its id, never its index.
- Props are owned, `Clone + PartialEq` data. A `ReadSignal<T>` prop is for a value that
  changes often while the parent stays put. Otherwise pass the value.

## 3. Rust in place of eval and hand-written JS

- An element's focus, scroll and size come from `onmounted`
  (`MountedData::set_focus`, `scroll_to`, `get_client_rect`), held in a signal.
  `document::eval` for these is a finding (`composer.rs` caret, `bar.rs` scroll,
  `page.rs` measure).
- Keyboard handling sits on the element that owns it (`onkeydown`), with focus placed
  by rule 1's primitives. A capture-phase listener on `document` (`windows/keys.js`) is
  a finding: fix where focus is lost instead.
- `eval` is allowed only where nothing in Rust can do the job, and each site carries a
  `// eval: <why no Rust API>` line: CodeMirror's mount (`desk.rs`), the camera
  scanner (`pairing/camera.rs`), the clipboard until a Rust call exists, and the
  self-check's probes in `desktop.rs`. A new site needs that line and a reviewer's
  agreement.

## 4. Styling has one source and one layer scale

- Tokens come only from the one sheet (`tailwind.css`, copied from the kit's design
  system). No literal colours, sizes or shadows in component CSS.
- Prefer Tailwind utilities in `class:`. A component's own CSS file holds only what
  utilities cannot say, named for that component.
- Stacking: overlays go through `portal`. `z-index` appears only as a token from one
  layer scale (base, sticky, overlay, toast). A bare number is a finding.
- No `position: fixed` outside a primitive or the window's own chrome.
- Layout regions are CSS grid with container queries (the board already works this way). Never
  measure in JS to lay out.

## 5. Every interactive component has a WebKit spec

The `web` feature (`src/fixture.rs`, C8's fixtures) exists to drive component tests;
use it. VirtualDom tests check structure; they cannot check focus, keys, overlays or
layout.

- Lane: `dioxus/crates/tend-app/e2e/`, Playwright **WebKit**, run with `bun test` by
  path against `dx bundle --web --release --features web`. Copy the shape of the
  primitives' own specs (`9a75825/playwright/*.spec.ts`).
- Each interactive component gets one spec, written before the change: it opens; focus
  moves in; Tab stays in where it should; Esc closes and focus returns to the trigger;
  outside click closes; arrows and Enter work; roles and `aria-*` are right; axe
  reports nothing (module A3).
- Each region gets a screenshot at 1280 px and at 390 px, compared with its board in
  `backlog/rust-rewrite/design/system/*.html`. A diff over the threshold fails. A region already
  off its board is recorded in `e2e/boards.json` and listed in issue 05, and it may not drift
  further (`e2e/boards.e2e.ts`).
- A UI bug fix starts as a failing spec in this lane. A fix with no spec is not done.

## 6. The loop is fast, and the real window comes last

- Iterate on the web build with fixtures:
  `cd dioxus/crates/tend-app && mise exec -- dx serve --platform web --features web`.
  RSX edits hot-reload in under 100 ms; a Rust edit rebuilds in about 5 s.
  `--hotpatch` is broken at this pin; don't spend time on it.
- Look at it in Playwright WebKit (screenshots), not in Chromium: Chromium hides
  WebKit's costs.
- The real desktop window (`--test sheet_window`) and computer-use QA come once per
  slice, at the end. They are not the inner loop.

## 7. Good UI, not just working UI

Reliable is the floor. A screen also has to look and read well. Load Anthropic's
`frontend-design:frontend-design` skill alongside this one for every screen or region
you build or reshape, and apply it inside Tend's fixed direction:

- **The direction is fixed; don't reinvent it.** Tend's palette, type and tokens
  (`tailwind.css`, `docs/design-system.md`) and its design boards
  (`backlog/rust-rewrite/design/gardens.html`, `design/system/*.html`) are the brief,
  and "the brief's own words always win". Skip that skill's palette, typeface and
  token-plan steps. Where a board leaves something open, decide it in the boards'
  vocabulary, and draw it on the board before building it.
- **Take its craft:**
  - Structure is information: borders, dividers, numbering and labels appear only
    where they encode something. Hierarchy comes from type and spacing, not boxes
    around everything.
  - Spend boldness in one place per screen and keep the rest quiet.
  - Motion answers a person's action (open, expand, confirm) and respects reduced
    motion. No ambient entrances or hover flourishes.
  - Copy is plain and active: sentence case, a press says what it does, an action keeps
    its name through the flow ("Publish" → "Published"), errors say what happened and
    what to do, an empty region invites the next action.
  - The quality floor: visible keyboard focus, 390 px, contrast, reduced motion.
  - Self-critique from WebKit screenshots: look, then remove one accessory.
- **Tend's standing rulings win where they differ from it:**
  - A button carries a glyph: icon-only, or icon plus word, never a bare word. A
    row's press is glyph-only, styled like the ⋯ button.
  - No coloured left-border accent. State is shown as dot · word · lead press.
  - No legend or caption that explains what an element means. If it needs one, fix
    the element (AGENTS.md "Self-Explaining Surfaces").
  - Failures are a state in the header's slot (dot · word · verb), never a banner
    strip.

## 8. Slices

One widget or one region per slice: spec first, then the change, then `/simplify`, then
the `dioxus-reviewer` agent on the diff. A slice that touches more than one widget
family is split.
