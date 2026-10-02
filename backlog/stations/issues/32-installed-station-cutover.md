# ST-32 — Cut over the installed stations with a proved rollback

ID: ST-32
Status: ready-for-agent
Type: task
Created: 2026-09-26
Spec: [Stations](../spec.md)
Blocked by: [ST-29](29-authored-station-source.md), [ST-31](31-versioned-station-state-and-wire.md)

## Problem

Brian's daily driver and `ai-sharing` authored source include symlinked
station directories, running and resting Workers, and a remote daemon.
An update cannot depend on a quiet remote: Brian chose prompt, forced
cutovers even if a current turn must be interrupted. A code-only migration is
not proof that the installed app and remote machine can reopen their state.

## Outcome

An operator can update host and remote, migrate authored sources, verify the
installed stations, and recover exactly from a failed step.

## Acceptance criteria

- [ ] Write an ordered dry-run/preflight that identifies exact build/source
  hashes, each source root and symlink target, state versions, machines,
  ownership, active sessions and pending work without printing credentials or
  conversation contents. A failed preflight mutates nothing.
- [ ] Make private, checked backups of local/remote state and authored source
  before stopping either daemon or changing a path. Record how to restore the
  old matching binary and state; a newer-schema file must never be opened by
  an older build as though compatible.
- [ ] Exercise the stop/hold/update/restart sequence on disposable state first,
  then the real host and remote under the user's existing update authorization.
  The sequence cannot wait indefinitely for quiet, cannot replay a prompt, and
  reports any interrupted active turn accurately.
- [ ] Migrate only approved `ai-sharing` station sources, keep unrelated local
  edits, and keep the unfinished Day source out until Brian separately
  authorizes it. A source conflict is surfaced for human resolution.
- [ ] Compare pre/post inventories: IDs, live/archive location, transcripts,
  mail, requests, source fingerprints, active program and remote ownership;
  prove desktop and phone can reach the same station and Workers can revive.
- [ ] Test failure injection at each commit point and document roll-forward
  or rollback. Do not delete the backup until the release is observed healthy.

## Comments

2026-09-26 — This ticket owns the operational cutover, not permission to
perform it from a speculative PR. Brian has authorized prompt forced updates
and a backup-backed installation in the current session.

2026-09-30 — The code side is ready (ADR 2026-09-30). This ticket stays Brian's: moving `~/.config/tend/contexts`, mirroring `examples/stations/brian` into ai-sharing (written stations must adopt the renamed data shapes), and installing the build.

2026-09-30 — Two facts from the #447 review for the install order. The live
setup's `lib/babysit.ts` (`openedBy`, and the withdraw check near line 204)
reads a request's sender as `{ kind: "context", contextId }`; under the
rename build it never matches and the babysit queue stalls without an error.
`examples/stations/brian` already reads `{ kind: "station", stationId }`.
And the boot-time layout migration has no inverse, so the pre-install backup
of the whole state directory (host and remote) is the only way back to an
older alpha.

2026-10-02 — The directory half (with [REL-09](../../releases/issues/09-setup-stations-directory.md)) is prepared and dry-run; Brian runs it. Tool: `tooling/maintenance/cutover-stations-directory.ts` (`preflight | cutover | rollback | verify`, every path named, no defaults).

What it changes, and only this:

- ai-sharing: `git mv brian-setup/tend/contexts brian-setup/tend/stations` (ignored files move with it), path references rewritten in ~30 tracked files (setup tests, `bootstrap-machine.sh`, `prs-local-daemon.sh`, `replacements.ts`, `brian-setup/pi/tests/review-pr-tend-mode.test.ts`, docs), one commit, never pushed. Words like "two contexts" and `canvas.contexts` stay.
- `~/.config/tend`: the `contexts` link goes, a `stations` link to the new setup directory takes its place; `tsconfig.json` includes `stations/**`.
- App state (`~/Library/Application Support/dev.michiadas.tend`): `settings.json` `contextsDirectory` becomes `stationsDirectory: ~/.config/tend/stations`; every `remote-station-ownership-v1.json` `sourceDirectory` moves to the `stations/` path, keeping station id, machine, fingerprint and `confirmed`, so dev-brian keeps each station's identity and history (the fingerprint is content-only); station-load records that name another stations root move to `station-loads.before-stations-cutover/`.
- No daemon or shell change was needed: the shell already prefers `stations/`, decodes `contextsDirectory`, and launches `--stations-directory`.

Why the station loads move: a load record whose `destinationRoot` is not the current stations root is a fatal boot failure ("The station load admission authority is invalid", `station-load.ts` `validateAdmission`). The dry run hit it. The live install holds three such records: two `replacement-completed` and one admitted on 2026-09-18 that never progressed. The same failure follows any change of the stations directory in Settings; that wants its own ticket.

Dry run on copies (`cp -R` of `~/.config/tend` and the app state, `git clone` of ai-sharing, absolute paths re-pointed at the copies):

- Cutover then rollback: `diff -r --no-dereference` of config and app state against the pre-cutover copy is empty, modes and file types match on all 748 entries, the setup tree hash after the revert commit equals the pre-cutover one (`c8cc7897`), status clean.
- Cutover, then an isolated source daemon on the copy (ssh/gcloud/zellij/agent CLIs shimmed off, phone arm off, so it cannot reach dev-brian, the relay or a live session): all eight setup stations on the board, tunnels `ok` locally, the seven dev-brian stations held by `brian_theoai_ai@dev-brian` (reconnecting, as expected offline), the ownership ledger kept all seven entries on the `stations/` paths. `verify` passed. Rollback after that daemon run restored settings, ledger, loads and setup byte for byte.
- Setup suite (`scripts/test.ts`): 394 pass / 2 fail both before and after; the two failures (`lib-copies`: `workers/lib` drifted from `lib/`; `workers/wait-access`: imports a `recovery-actions` module the setup no longer has) predate the move.

Brian's run (Tend quit for steps 3–4 only):

1. `cd ~/dev/tend && git pull` (the tool is on main). `cd ~/dev/ai-sharing && git checkout main && git pull --rebase --autostash`. Nothing staged; `brian-setup/tend` clean (unrelated edits elsewhere are fine).
2. Quit Tend (⌘Q). Preflight refuses while a daemon answers on the socket; if it still answers after a few seconds, `launchctl bootout gui/$(id -u)/dev.michiadas.tend.daemon` and wait for it to exit.
3. Preflight, which changes nothing: `bun tooling/maintenance/cutover-stations-directory.ts preflight --config ~/.config/tend --app-state "$HOME/Library/Application Support/dev.michiadas.tend" --setup ~/dev/ai-sharing`. Expect 8 stations, about 30 rewritten files, 7 ownership moves on dev-brian and 3 archived station loads.
4. Cutover: the same command with `cutover` and `--backup "$HOME/Library/Application Support/Tend-install-backups/stations-cutover-20261002"` (a new directory). On a stop it prints the rollback command.
5. Push ai-sharing: `cd ~/dev/ai-sharing && git pull --rebase --autostash && git push origin main`.
6. Pull the devbox: `ssh dev-brian 'cd ~/dev/ai-sharing && git pull --rebase'`. The remote daemon reads its own transferred trees, not this checkout. The pull only keeps the devbox's scripts and bootstrap in step.
7. Reopen Tend. Settings › Stations shows `~/.config/tend/stations`.
8. Reload: once every station's pending version settles, reload any station that still offers one (or `host.reload` over the socket, retrying "reconciliation is busy").
9. Verify: `bun tooling/maintenance/cutover-stations-directory.ts verify --backup "<the backup>"` prints all eight stations; the dev-brian ones should be running, not reconnecting. Check one Worker revives and the phone reaches a station.
10. To roll back: quit Tend, `… rollback --backup "<the backup>"`, push the revert commit it made if step 5 ran, pull the devbox, reopen.
11. After a healthy day, delete the backup and `station-loads.before-stations-cutover/`. `~/.config/tend/contexts.links-20260917-125802` dangles after the move and can go. Setup mirrors stop renaming `stations/` to `contexts/`. ST-34 can then retire the `contextsDirectory` alias, the `contexts/**` tsconfig include and `--contexts-directory`.
