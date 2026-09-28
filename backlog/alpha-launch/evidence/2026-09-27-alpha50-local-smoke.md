# Alpha.50 local install and smoke, 2026-09-27

This is a local daily-driver checkpoint, not a public alpha release proof. The
source installed was main `98ebe7830` at `0.0.1-alpha.50`; the later Workers
roster/header fix `8c628df07` is on main but is not in this installed bundle.
The app was built locally, ad hoc signed, and installed at `/Applications/Tend.app`.

## Local gate before install

- `bun run check-types` and `bun run check-deps` passed.
- The ordinary five-shard `bun run test` completed with 9,475 passing, 139
  skipped, 18 todo, and zero failures across 9,632 tests in 629 files. It took
  714.6 seconds, so the separate REL-02 under-seven-minute target remains open.
- Packaged `bun run test:gate` completed with 169 passing, eight expected
  skips, and zero failures. `bun run tauri:build` succeeded, and deep strict
  code-signature verification passed for the local app bundle.

## Install boundary

Full private pre-stop and post-stop archives of the three Tend state roots were
verified before replacing the app. The stopped alpha.49 app remains in the
private rollback directory. The archives exclude only the live Unix socket;
they are not committed. No remote daemon or Day station was changed. The
alpha.50 local daemon reported `ready` with the exact build ID after install.

## Computer-use observations

- The app opened and rendered Home, Settings, Stations and Workers. Settings
  showed `0.0.1-alpha.50` and no update channel, so this does not prove OTA.
- Stations showed no managed shipped station and six owned stations in this
  existing profile. Tunnels rendered locally but its own page reported missing
  `WORK_USER` and a sample DNS failure. This is evidence for AL-01's stock
  source and first-run quality work, not a clean-profile proof.
- Dev-brian stations repeatedly said reconnecting. A direct `ssh dev-brian
  true` check through the configured Google Cloud IAP route refused because
  its credential requires interactive reauthentication. The local daemon
  remained ready. This episode is an authentication failure; CS-09's typed
  resource-busy fix cannot resolve it. AL-06 still needs a UI reason and a
  loaded Mac↔Linux recovery proof after sign-in.
- With Brian's explicit approval, Workers was temporarily configured for
  `local`. A settings save made it `outdated`; Settings → Stations → Reload
  Workers made it `active`. The generic Home reload initially reported every
  station current, so that path deserves a focused ST-22 live check. The
  Workers page then showed zero local workers, while its subtitle still said
  `Work · Devbox`; the latter is fixed on main after this bundle. A local
  roster validation refusal appeared briefly after a daemon restart, but its
  exact cause was not established; a later app reconnect showed the empty
  local roster. No roster file was deleted for this test.
- The New worker intake offered installed OpenCode as a provider, but its
  model control offered only `default`. No worker turn was sent because that
  control did not establish an explicit OpenCode Go route. The first-worker
  and model-choice alpha proof remains open.

One exact-path `open /Applications/Tend.app` attempt returned LaunchServices
`kLSNoExecutableErr` after a UI quit. The bundle's declared executable exists
and passes strict signature verification; a later computer-use app bind opened
the window. A read-only audit found no source mismatch and no retained launch
log. Capture a recurrence before changing install code.

## Remaining release proof

This run does not close REL-01/02/04, AL-01/06/07, ST-22, or the first-worker
gate. Restore dev-brian as Workers' machine after the temporary local smoke is
finished, so its remote roster becomes visible again when access returns.
