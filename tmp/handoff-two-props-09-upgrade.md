# Handoff → ticket 09, painless upgrades

From: ticket 08 ("Board flag, board-scoped"), resolved 2026-08-01 (`b74cf156`).
Worktree `/Users/brianmeier/dev/tend-wt-canvas`, branch
`claude/two-props-daily-driver`. Never push.

## Where things stand

Both propositions are now said and scoped: 04 and 05 stated them, 06–08 acted on
them. Prop 2 is behind `boardEnabled: false` in `settings.json` and prop 1 has
lost three of its four frictions' worth of groundwork. 09 takes the friction
every ticket above has been paying by hand: **installing a new build still means
TERMing the old daemon yourself**, or the new app adopts it and quietly misses
routes the new build added.

Read `.scratch/two-props-daily-driver/issues/09-upgrade-handshake.md`. It is
specific about what already exists (`/v1/health` carries `buildId`, the Rust
probe decodes but deliberately never compares, the pid lock at `${socket}.lock`,
launchd with no KeepAlive, the renderer's `LOCAL_BUILD_SKEW_ISSUE` copy) and what
to add — so most of the work is joining pieces that are already in the tree.

**Read its `## Comments` before designing anything.** Ticket 06 left a note
there: `SessionRecord` gained `launch` and the record schema rejects excess
properties, so a **pre-06 daemon refuses a post-06 `session-registry.json`**.
Retirement must therefore be forward-only — retire the OLD daemon, never hand a
new registry to one — and the failure mode when an old daemon does start against
a new registry is worth checking while implementing.

## Gates

09 is Rust-heavy, so it takes the full set. From
`/Users/brianmeier/dev/tend-wt-canvas/tend`:

- `bun test` — **847** pass / 0 fail as of 08 (was 838). Judge by `0 fail` and
  grep the output for `(fail)`; never chase the total.
- `bun run check-types`
- `bun run build:sidecar && bun run build`
- `cargo test` from `src-tauri/` — **101** pass / 0 fail as of 08 (was 97).

Note: `cargo fmt --check` is dirty across seven files in `src-tauri/`, four of
which 08 never touched. The tree is not rustfmt-clean at HEAD and it is not a
gate — don't reformat the world inside this ticket.

## What 08 learned that matters here

- **The spec's line numbers still drift; find things by content.** 08's spec
  cited seven positions and every one had moved. `grep` the symbol, don't trust
  the number. 09 cites `daemon-host.ts:848`, `daemon.rs:198-203`,
  `daemon-host.ts:142-181` — same treatment.
- **The "not gated" list is a decision, not an omission.** 08 left `src/settings.ts`
  (vestigial, already drifted) alone because the spec said so, and that was
  right. 09's equivalent is "Renderer: zero changes" — believe it.
- **Prove the load-bearing path, not just the shape.** 08's flag would have
  silently re-enabled itself on the next stray blur if `readSettingsForm` had not
  carried the key; the unit test that catches it is a settings-form submit, not a
  serde assertion. 09's equivalent is the `retire_daemon` unit against a live
  `sleep 30` target — a mocked kill proves nothing about a TERM landing.
- **`bun test` reports only the first failing assertion per test.** Re-run until
  the count stops moving.

## Owed, not done — two manuals, one install round

Both are code-and-tests-only claims that no fake can make good, and 09 is the
ticket that makes the install itself painless enough to do them:

1. **The live revive smoke (from 06).** Reboot or `pkill -9 zellij`, press
   **Revive** on a stopped card in the installed app, confirm the program is
   actually running (not a suspended pane), and take the session over.
2. **The board flip-check (from 08).** Set `boardEnabled: false` in the installed
   app's `~/Library/Application Support/dev.michiadas.tend/settings.json`,
   confirm the session-card chips, the region chips, the window board column and
   the agent's `board_update` / `board_look` tools are all gone while intake,
   presentation strips and statuses are alive — then flip it back.

Until 09 lands, both still need the ritual: TERM the old daemon before
installing, or the new app adopts it.

## Open questions for Brian

08 decided nothing beyond its spec. Two notes are recorded in its `## Answer` for
the record — the rustfmt dirt above, and that `tend_render_artifact`'s `canvas`
component type is still available to an agent with the board off (that one is the
map's already-parked "public-build shape" question, not a new one) — and neither
needs an answer.

Still open, unchanged:

1. **From 06** — five items: adapter-gone refusing a revive; the HTTP code for
   `session-revive-unavailable` (503 today, 400 defensible); two user-facing
   revive strings for veto; archiving keeping the launch on the record. Full text
   in `tmp/handoff-two-props-07-hazard.md`.
2. **From 05** — the hero mockup still shows the board (prop 2 peeking before its
   act), and the moved session is copy rather than motion. See
   `tmp/handoff-two-props-06-revival.md`. The 04 items on that list are closed by
   `3f975d6e`; do not re-raise them.

Nothing 08 touched invalidates any other ticket on the map. 10 (watcher
durability) and 11 (ad-hoc starter + types) are untouched by the flag; 11's
vendored types are not board types.
