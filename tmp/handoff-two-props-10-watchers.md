# Handoff → ticket 10, watcher durability + visibility

From: ticket 09 ("Painless upgrades", resolved 2026-08-01 — `6a2cd29c`,
`9982c217`). Worktree `/Users/brianmeier/dev/tend-wt-canvas`, branch
`claude/two-props-daily-driver`. Never push.

## Where things stand

Three of the four daily-driver frictions from ticket 03 have now fallen:
sessions survive restarts (06), a backup beside a context no longer takes every
context down (07), and installing a new build retires the old daemon by itself
(09). Prop 2 is behind `boardEnabled: false` (08). **10 is the third friction:
a context's watcher can fail silently, and the person running it finds out by
noticing nothing happened.**

Read `.scratch/two-props-daily-driver/issues/10-watcher-durability.md`. It is
unusually specific — a core half (`toolkit.run(effect, {label?})`, a
`runtimeFailures` queue that carries the cause's first line, an issue `detail`
the renderer *already* renders end to end), a userland half (a new
`supervisedLoop` in `src/supervised-loop.ts`), and an adoption half (three
pr-* contexts switch their bare `catchAll` + `repeat` loops over to it). The
renderer needs zero changes; so did 09, and that held.

## Gates

10 is TypeScript-only on its face — but check before you skip cargo. From
`/Users/brianmeier/dev/tend-wt-canvas/tend`:

- `bun test` — **849** pass / 0 fail as of 09 (was 847). Judge by `0 fail` and
  grep the output for `(fail)`; never chase the total.
- `bun run check-types`
- Only if `src-tauri/` or any file `include_str!`d by it is touched:
  `bun run build:sidecar && bun run build`, then `cargo test` from `src-tauri/`
  — **110** pass / 0 fail as of 09 (was 101).

Still true from 08: `cargo fmt --check` is dirty across several files in
`src-tauri/` and is not a gate. Do not reformat the world.

## What 09 learned that matters here

- **The spec's line numbers drift; find things by content.** 10 cites
  `runtime.ts:1057`, `model.ts:136-147`, `wire-vocabulary.ts:86-92`,
  `ui/src/App.tsx:924-928`, `:433-461`, `:737-749`, `~:1160-1170`, `:5073`.
  Every position 09 was handed had moved. `grep` the symbol.
- **Measure the before, not just the after.** 09's TERM handler claim ("the
  finalizers never ran") was worth ten minutes to *prove*: a throwaway copy of
  the old entrypoint, spawned and TERMed, exited 143 and left the socket and
  lock on disk. The test that followed asserts a real difference rather than a
  believed one. 10's equivalent is the mute death — show the failure vanishing
  today before showing the detail line tomorrow.
- **Some rules must not be tested end to end.** 09 pinned `pid > 0` one layer
  below `retire_daemon`, because a regression caught end to end would have
  signalled the developer's own process group. Ask what a failing test *does*,
  not only what it proves. (10's analogue: nothing that runs a real interval
  loop against wall-clock time — the ticket already says TestClock.)
- **`bun test` reports only the first failing assertion per test.** Re-run
  until the count stops moving.

## Owed, not done — three manuals, one install round

None of these can be made good by a test, and 09 is what makes the install
itself painless enough to do them in one sitting:

1. **The live revive smoke (06).** Reboot or `pkill -9 zellij`, press **Revive**
   on a stopped card in the installed app, confirm the program is actually
   running (not a suspended pane), take the session over.
2. **The board flip-check (08).** Set `boardEnabled: false` in the installed
   app's `~/Library/Application Support/dev.michiadas.tend/settings.json`,
   confirm the session-card chips, region chips, window board column and the
   agent's `board_update` / `board_look` are all gone while intake,
   presentation strips and statuses are alive — then flip it back.
3. **The auto-retire check (09).** Install a build with a **bumped**
   `TEND_BUILD_ID` over a running old daemon: it should be replaced with no
   manual `pkill`. **The bump is load-bearing** — the fingerprint is the app
   version, two builds of one version are indistinguishable by design, and the
   version has not moved since 06. The remaining documented step is quitting the
   old **app** first: pre-handshake shells join anything, and only the new shell
   knows how to retire.

The TERM-the-old-daemon ritual is no longer required for a version-bumped
install. It is still the safe habit for a same-version rebuild, which the
handshake cannot see.

## Open questions for Brian

09 decided nothing beyond its spec. Two notes sit in its `## Answer` for the
record — the ESRCH verdict is gated on the socket rather than answered blindly,
and the `pid <= 0` rule is pinned one layer below `retire_daemon` — and neither
needs an answer.

Still open, unchanged:

1. **From 06** — five items: adapter-gone refusing a revive; the HTTP code for
   `session-revive-unavailable` (503 today, 400 defensible); two user-facing
   revive strings for veto; archiving keeping the launch on the record. Full
   text in `tmp/handoff-two-props-07-hazard.md`.
2. **From 05** — the hero mockup still shows the board (prop 2 peeking before
   its act), and the moved session is copy rather than motion. See
   `tmp/handoff-two-props-06-revival.md`. The 04 items on that list are closed
   by `3f975d6e`; do not re-raise them.

Nothing 09 touched invalidates another ticket on the map. 10 and 11 are
TypeScript-side and unaffected by the retirement handshake; 11's vendored types
are not wire types.
