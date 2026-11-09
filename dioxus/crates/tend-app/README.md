# tend-app

The Rust app. The desktop root (`src/desktop.rs`, R1) mounts the first window of the saved
layout, every pane the one `Route`, its boards filled from the daemon of this build through the
adapters in `src/desktop/live.rs`. The `web` build (`src/fixture.rs`) draws C8's fixture data for
component tests; it never reaches a daemon.

The install folder is required (`--under <dir>`, or `TEND_APP_UNDER`), so the app can never reach
the installed app's daemon. How to run it against an isolated daemon, and its self-check, are in
`dioxus/owners/integrator.md` under "Running the app locally".

## Tests

```sh
mise exec -- cargo test -p tend-app
mise exec -- cargo check -p tend-app --features web --target wasm32-unknown-unknown
mise exec -- cargo test -p tend-app --features desktop --test sheet_window   # a real window; needs a screen
```

### The WebKit lane

`e2e/` drives the web build in Playwright WebKit, the engine the desktop window draws with. Once:
`cd e2e && mise exec -- bun install && mise exec -- bunx playwright-core install webkit`. Then, from `e2e/`:

```sh
mise exec -- bun run lane     # bundle the web build, then every spec below
mise exec -- bun test ./lane.e2e.ts   # one spec, against the last bundle
```

The bundle is `dx bundle --web --release --features web` into `.cache/tend-app-web/`: 80 s cold,
about 20 s after a Rust edit. The specs take about 7 s.

- `lane.e2e.ts`: presses on the fixture window. Its `test.failing` spec expects a wrong title, so
  a lane that cannot fail shows up as a failure.
- `catalog.e2e.ts`: every entry of `tend-wire/fixtures/next/view.json` drawn at `/catalog`, with
  axe over all of it (A3).
- `tip.e2e.ts`: the kit's tip (`src/kit/tip.rs`) on hover, focus, Esc, a press, a tap and a cut
  label, and where it stands.
- `menus.e2e.ts`: the kit's menu (`src/kit/menu.rs`) on an agent's ⋯ and a plan row's ⋯: roles,
  arrows, Enter, Esc, a click outside, where the focus goes, and axe.
- `overlays.e2e.ts`: every overlay closed by Esc, the focus back where it was, and by a click
  outside.
- `boards.e2e.ts`: each region at 1280 and 390 px next to its drawing in
  `backlog/rust-rewrite/design/system/`. The board's drawing is laid out as wide as the region,
  and both shots shrink to one sample per 8 px, so the words blur and the layout and colour
  stay. Only the top both shots share is compared. The share of samples that differ must stay
  within 0.03 of `boards.json`. A region at or under 0.08 matches its board. A `test.failing`
  spec sets the stand-up against the asks board, so the compare is shown to fail. After a region moves towards its
  board, `RECORD_BOARDS=1 mise exec -- bun test ./boards.e2e.ts` records it. Recording only
  tightens a share; loosening one is a hand edit to `boards.json`, with the reason in the commit.
  The shots and diffs land in `.cache/tend-app-e2e/`.

## The fast loop

Change a screen on the web build with fixtures, never in the real window:

```sh
CARGO_BUILD_JOBS=4 nice -n 15 mise exec -- dx serve --platform web --features web --port 8781 --open false --interactive false
cd e2e && mise exec -- bun look.ts http://localhost:8781/          # or /catalog
```

Under this load cap (`nice`, 4 jobs), the first build takes about 75 s. After that, RSX edits
hot-reload and a Rust edit in `tend-app` rebuilds in about 20 s. Without the cap, the spike measured
about 5 s. `look.ts` writes `.cache/look-1280.png` and `.cache/look-390.png` from WebKit, so look at
those, not at Chromium. The real window (`--test sheet_window`) comes once, at the end of a slice.

## The desk's editor

`editor/editor.js` is CodeMirror over the desk's textarea. `src/catalog/editor.bundle.js` is it built and committed, so the plain build needs no JS tools. After changing it, from a folder whose `node_modules` holds the `@codemirror` packages the TS kit uses:

```sh
bun build editor.js --minify --format=iife --target=browser --outfile=editor.bundle.js
```
