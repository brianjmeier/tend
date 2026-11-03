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

## The desk's editor

`editor/editor.js` is CodeMirror over the desk's textarea. `src/catalog/editor.bundle.js` is it built and committed, so the plain build needs no JS tools. After changing it, from a folder whose `node_modules` holds the `@codemirror` packages the TS kit uses:

```sh
bun build editor.js --minify --format=iife --target=browser --outfile=editor.bundle.js
```
