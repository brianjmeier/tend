# IH-04d — `alpha.86 ready` and the Refresh to install press (S3)

ID: IH-04d
Status: done
Type: task
Created: 2026-10-08
Priority: high — closes S3
Blocked by: IH-04b, IH-04c
Spec: [install-handover](../spec.md) §2.3 steps 4–6, §2.9

## Why

Brian decided: the install prepares in the background and the daemon/app
cutover happens only when he presses. The renderer has no persistent slot
for it — today's `daemon restarted` is a transient `Banner`
(`packages/renderer/src/shell/Shell.tsx:1806-1815`) — and no update row.
Brian's rules: every button carries a glyph (kit `Press` takes `icon`,
`packages/kit/src/primitives.tsx:215`); no explanatory captions; states are
words, not marks.

## What

One persistent slot on the board's status line (beside the connection word)
and one Settings row, both reading the same update snapshot:

- `alpha.86 ready` · **Refresh to install** (glyph `refresh`)
- `alpha.86 ready, untested` · **Refresh to install** (when the receipt says so)
- `alpha.86 waits: 1 conversation, dev-brian syncing` · **Switch now** (glyph `bolt`)
- `Switching to alpha.86`
- `Could not prepare alpha.86: <sentence>` · **Retry** (glyph `refresh`)
- `alpha.85 is kept: tend rollback` (after a `daemon-crashed` on a fresh build)

The press runs the hold-when-idle (IH-04c) → swap → commit → restart.
`tend update status` prints the same line; the Tend MCP exposes it as a
read. Nothing in these words needs a legend.

## How

- Renderer port: `packages/renderer/src/client/*` gains an `updates` port
  (`state()`, `install()`, `switchNow()`, `retry()`, `subscribe()`); the
  desktop adapter `apps/desktop/src/adapters/updates.ts` maps it to
  `native_update_state/install/cancel` and the `tend://update-state` event
  (`updates.rs:261-281`); a phone/dev harness adapter answers `unavailable`.
- `Shell.tsx`: the status slot renders the update state when present; the
  `daemon restarted` banner stays as is.
- `SettingsPage.tsx`: an "Updates" row at the top with the build id, the
  state word and the button; `(untested)` is the state word `ready,
  untested`, never a mark.
- Press flow: `install()` → the owner's `install` (IH-04b/IH-04c: hold →
  `artifact.install` → `commit_install` → `request_restart`); the shell
  relaunches by path (`open /Applications/Tend.app`, never `open -b`).
- What a restart loses is not a caption: the composer draft survives
  (`sessions.draft`); the Desk editor warns on its own unsaved buffer as it
  does for a window close.
- `apps/cli`: `tend update status` reads the shell's state through the
  daemon's `tools` catalogue entry `updates.status` (a read, projected like
  the others; `apps/daemon/src/transport/procedures.ts` + the catalogue in
  `packages/tend`), served by the daemon from the shell's last reported
  snapshot (the shell posts it on each change through its bridge).

## Tests

- `packages/renderer/src/shell/SettingsPage.test.tsx` and `App.test.tsx`:
  each state renders its exact words and button with a glyph; `ready,
  untested` reads as a state word; pressing Refresh to install calls the
  port's `install` once; the status slot shows the same text as the row.
- `apps/desktop/src/adapters/updates.test.ts`: the adapter maps snapshot
  phases (`Staged`, `Waiting`, `Installing`, failure) to the port's states
  and forwards `install`/`switchNow`/`retry`.
- `apps/cli/src/cli.test.ts`: `update status` prints the line from a fake
  daemon; `mcp.test.ts`: the read is listed.
- `packages/kit` contrast/design-system tests stay green (new glyphs, if
  any, are in `ICON_NAMES`, `wire-vocabulary.ts:20`).

## Done when

- `bun run test ui core` green; the design-system and contrast tests green.
- On the daily driver (Brian's press): a published newer build shows
  `alpha.86 ready · Refresh to install` within ten minutes; the press, with
  a conversation mid-turn, shows the waiting line and Switch now; after the
  switch the window is back on the board within seconds and `daemon.log`
  shows the new id `ready`. Until IH-05 lands, dev-brian's rows are blank
  for the ~150 s re-provision after the switch — accepted and named in the
  row (`dev-brian · Uploading…`).

## Ref

Spec §2.3 steps 4–6, §2.9.

## Comments

- 2026-10-09 (land): Done. Landed on main: the board's status line and the first Settings row read one update snapshot and say it in the same words (`alpha.86 ready`, `ready, untested`, `waits: …` with Switch now, `Switching to …`, `Could not prepare …: <why>` with Retry, `alpha.85 is kept: tend rollback` only on a `daemon-crashed` issue). Every press carries its glyph (refresh, bolt). Renderer update port `state/install/switchNow/retry/subscribe/publish`; the desktop adapter maps it to the shell's commands, plus a new `native_update_switch_now` that closes the waiting hold and installs under the forced hold. The board publishes its line to the daemon on change and on reconnect; `updates.status` is a catalogued read (agent base, Tend MCP, station handle `updates.status()`), and `tend update status` prints it. Tests: renderer `UpdateSettings`, `SettingsPage`, `App`, `platform/updates`; desktop `adapters/updates`; daemon `procedures`, `daemon-server`; cli `cli`, `mcp`, walking skeleton; shell `cargo test`; `check-types`, `check-deps`. Left for Brian: the daily-driver lines of "Done when" (a published build showing `ready · Refresh to install` within ten minutes, the press mid-turn showing the waiting line and Switch now, the window back on the board and `daemon.log` showing the new id `ready`) wait for the next alpha install.
