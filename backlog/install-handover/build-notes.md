# Install handover — build notes

What a build agent needs that the spec and tickets do not say: the environment,
the gates, the traps hit while designing this on 2026-10-08, and how a slice
lands. Read with `spec.md` and the ticket in `issues/`.

## Rules that apply to every slice

- Brian's rules: `AGENTS.md` (Tend contract), behavior-first TDD, IO injected
  (clock, timers, fs, spawn, env are parameters; tests pass controlled ones; no
  mocks of internals, no fake timers), no optional fields or silent defaults,
  no explanatory comments, no text-only buttons (every `Press` carries an
  `icon`), self-explaining words instead of captions.
- Commits: Conventional Commits (`feat(updates): …`, `fix(stations): …`),
  ending with the `Co-Authored-By` line the session gives. Tend changes go
  straight to `main` once green (no PR): `git fetch && git rebase origin/main`,
  rerun the touched suites, `git push origin HEAD:main`. Never force push,
  never merge main into a branch.
- Never touch `~/.config/tend/`, and never write to the installed app or its
  state (`/Applications/Tend.app`, `~/Library/Application Support/dev.michiadas.tend/`)
  except through the install step below, and only when the ticket's
  "Done when" asks for QA on the installed app.
- `examples/stations/brian/` is mirrored into the live setup at
  `~/dev/ai-sharing/brian-setup/tend/contexts/`. A change to a station there
  is applied to both: copy the source file, and apply test-file changes as a
  patch with `sed -e 's/dev-example/dev-brian/g; s/example-org/get-theo-ai/g'`
  (the ai-sharing copy is de-sanitised; never overwrite its tests wholesale).
  ai-sharing changes touch only `brian-setup/` and go straight to its `main`.
  Its tests: `cd ~/dev/ai-sharing/brian-setup/tend && TEND_REPO=<tend tree>
  env -u CLAUDECODE bun scripts/test.ts <files…>`; `lib/*/desk-standing.test.tsx`
  and `lib/*/worker-*.test.ts` fail on missing `../testing/*` modules
  regardless (pre-existing).

## Environment

- **Bun**: `~/.bun/bin/bun` is 1.3.2 and shadows `/opt/homebrew/bin/bun`
  1.4.2, which CI pins and `tooling/test-shards.ts` requires. Always run
  `env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun …`. `CLAUDECODE=1`
  hides bun's per-test `(pass)` lines and breaks a relay fixture that parses
  them.
- **node_modules**: a worktree has none. Do not `bun install` into the main
  checkout. Symlink `node_modules` from a worktree whose `bun.lock` is
  byte-identical (`cmp bun.lock <other>/bun.lock`); the main checkout's
  copy lagged the lock on 2026-10-08 (missing `@modelcontextprotocol/server`).
- **Gate shard**: `bun run test:gate` needs
  `TEND_CHROMIUM="$HOME/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"`
  (chromium-1134 is too old: `isPointInFill` refuses a point object).
- **Full suite**: `bun run test` (core, stations, machines, ui, examples;
  ~5 min wall on this Mac) plus `bun run test:gate` (~5 min). A shard that
  stops printing for minutes at full CPU is hung (seen in `ui` on
  `apps/desktop/src/tauri-client.test.ts` when a wire fixture lacked a field) —
  kill it and run the file alone.
- **Types and boundaries**: `bun run check-types` (core, ui, examples) and
  `bun run check-deps` before every push.

## Traps that cost time on 2026-10-08

- **A new required field on a session/wire record** must reach every strict
  decoder (`state-document.ts`, `board-stream.ts`,
  `daemon-channel-client.ts`, `shared-verbs.ts`, kit `RegionProps`) and every
  fixture that writes the record by hand (≈100 files for `callsign`). Spread
  overrides that change `id` must change the derived field too, or the
  decoder refuses duplicates. Raw JSON fixtures in
  `daemon-channel-client.test.ts` and `apps/desktop/src/tauri-client.test.ts`
  are easy to miss.
- **A new kit export** a station view may import must be promised in
  `packages/protocol/src/station-view-surface.ts` (`tend-view-runtime.test.ts`
  pins it), or the installed daemon refuses the view.
- **A new React context name** must be added to the allow-list in
  `tooling/station-vocabulary.test.ts`; the word `context` anywhere else in
  source (fixture prose included) fails that guard.
- **State document**: a new field needs a ladder rung in
  `state-document-version.ts` (append to `LADDER`; tests per rung in
  `state-document-version.test.ts`). The store stamps the writer build on
  every save, and an older build refuses the file — every install is one-way
  until S7.
- **Station desks draw their own header** (`PageHeader` in the Workers desk),
  so a change to the shell's session header does not reach them.
- **`host.reload`** is user-only and not in the CLI catalogue; call it over
  the socket with `{stationId, expectedFingerprint}` (see "Install" below).

## Install on the Mac (until S3 replaces this)

1. Bump `native/tend-shell/Cargo.toml`, `native/tend-shell/tauri.conf.json`,
   `packages/protocol/src/wire-vocabulary.ts` (`TEND_BUILD_ID`) and the
   `tend-shell` entry in `Cargo.lock`; commit `chore(release): alpha.N`.
2. Build in the worktree, reusing the main checkout's cargo cache:
   `CARGO_TARGET_DIR=~/dev/tend/.cache/cargo PATH="/opt/homebrew/bin:$PATH" bun run tauri:build`
   → `~/dev/tend/.cache/cargo/release/bundle/macos/Tend.app` (ad-hoc signed).
3. `ditto` it to `~/dev/tend/.cache/install-backups/<yyyymmdd>-alphaN/Tend-alphaN.app`
   and derive `~/dev/tend/.cache/install-alphaN.sh` from the previous script
   (it verifies codesign and versions, quits the app, backs up the state
   JSON, swaps `/Applications/Tend.app`, keeps the previous app).
4. `open /Applications/Tend.app`; wait for `Tend daemon ready.` in
   `daemon.log` (55–80 s today — S1 removes it); dev-brian re-provisions on
   its own (~150 s until its stations are back).
5. Nothing waits for a Reload since S6: a station version that builds
   activates on its own. A station wearing `reload-failing` takes one: POST
   `/v1/rpc/host.reload` over the unix socket
   (`fetch(..., { unix: <state>/tend.sock })`) with
   `{stationId, expectedFingerprint}`.
6. QA in the installed app with computer use (Tend's webview needs
   full-screen control).

## Running the build as a workflow

- One slice per writer; never two writers on the same files at once (the
  spec's "Build order and dependencies" names each slice's file set). Each
  slice in its own worktree, landing on `main` in dependency order, rebased
  before push.
- Per slice: read the ticket and the spec section → write the failing tests →
  implement → full gates → adversarial review (an independent reviewer
  agent reads the diff against the ticket) → fix → push → set the ticket
  `Status: done` with a result note under `## Comments`.
- An alpha is cut only after the slices it carries are on main and the full
  suite plus the gate is green; the install is the last step and needs
  Brian present unless he has said otherwise.
