# UPK-69 — A ready update installs and switches from the daemon: `updates.install`, `updates.switch`, `tend update install|switch`

ID: UPK-69
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

Report R-126 (the Upkeep keeper). After `bun run install:local` publishes a build, `updates.status` says "alpha.139 ready", but only Brian's Install and Switch now presses in the app window could finish it. Those presses exist only as the Tauri commands `native_update_install(token)` and `native_update_switch_now`; the daemon could only read the update line the app reports. The keeper may install builds unattended, so landed fixes waited for Brian.

## What

- Shell (`native/tend-shell/src/desktop/update_checks.rs`): the update-check socket the shell already serves (`update-check.sock`, poked by install:local) also answers `GET /native/update-state`, `POST /native/update-install/<token>` and `POST /native/update-switch`. They call the same `owner.install(token)` and `owner.switch_now()` the presses call, so an install still holds through `hold_when_idle` and waits for idle conversations. Answers: 200 with the snapshot, 409 with the owner's refusal.
- Daemon: `updates.install` and `updates.switch` catalogue verbs (optional `build`). The local daemon reads the app's state on that socket, refuses a different ready build, and installs with the offer's token (`transport/update-status.ts`, `transport/app-updates.ts`). "Install from the Mac app; this daemon has no app attached." when no app listens or on a remote machine's daemon; "Nothing is ready to install; run install:local first." when nothing is staged. Answers the snapshot without its token.
- Access: the user on the desktop (a paired phone is refused: "Updates are the desktop's alone."), and sessions holding a grant for the operations. They are not in the agent base set. Upkeep's keeper is granted `{operations: [updates.install, updates.switch], resources: [@tool]}` through `sessionCapabilities`. The keeper is the session named in Upkeep's state, and no other session holds the grant. Operation labels are free strings, so a daemon without these verbs accepts the grant unchanged.
- Station handle: `tend.updates.install` and `tend.updates.switch`; a session-owned station has neither (`station-hosting.test.ts`).
- CLI: `tend update install [<build>]` and `tend update switch [<build>]`. The help text and the `updates.status` description name them as the next step.

## Comments

- Tests: `procedures.test.ts` (forwards one install with the offer's token; refuses a different build; switch only for a build that waits; refuses with no app and with nothing ready; a session without the grant is refused, and one with it installs), `app-updates.test.ts` (the socket routes; null when no app; a 409 is spoken; a 404 says to use the Mac app), `update_checks.rs` (the daemon's install request installs as the press does and holds `Hold::WhenIdle`, then switch holds `Hold::Forced`; route parsing), `cli.test.ts` (prints the snapshot or the refusal), `upkeep/tend.station.test.ts` (only the keeper holds the grant).
- Landed in the commit that adds this ticket.
