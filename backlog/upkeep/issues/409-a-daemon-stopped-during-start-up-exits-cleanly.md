# UPK-409 — A daemon stopped during start-up exits 0: the installer is killed first and sign-in watchers are left to the OS

ID: UPK-409
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-551 (report 296). A daemon told to stop soon after start-up could sit for seconds and exit 1 with "Shutdown did not finish cleanly … the services phase did not drain by its deadline". The release gate `daemon-sidecar.test.ts` "SSH refuses at once" failed about 1 run in 6.

Services owners stop in the order they registered. Before the station-types installer's owner (registered last, after "Tend daemon ready.") got to kill it, agent accounts' sign-in watchers (`agent-accounts.ts`) and the gcloud sign-in watcher (`daemon-sidecar.ts`) closed their `fs.watch` handles. On macOS, Bun's `close()` blocks the main thread 0.9–2.7 s in the daemon (up to 3.5 s standalone). The installer ran on and the services phase missed its 1500 ms deadline. Killing the installer first alone gave 9 of 12; the watcher closes alone overran the deadline.

## What

- `startOwnedSubprocess` also kills its child through `runtime.onShutdown`, which fires before any phase drains; the listener is dropped once the child exits. The runtime exposes `onShutdown`.
- `watchSignIn`'s stop takes the runtime's `StopReason`. For `"shutdown"` it ends its checks and ignores further events, but does not close its `fs.watch` handle: the process is exiting and the OS reclaims it. Every other stop (account removed, a watch that failed) closes it as before. Agent accounts and the gcloud watcher pass the reason their owner receives.
- A killed installer leaves no half-written install that counts: `.installed-by` lives inside `types/`, which the installer removes first and stamps last, so the next start installs again.

Tests: `disposable-subprocess.test.ts` (the child is signalled before earlier owners stop; an exited child is not signalled), `sign-in-watch.test.ts` (a shutdown stop closes nothing and hears nothing more; an ordinary stop closes; an awaited folder arms nothing after shutdown), `agent-accounts.test.ts` (removal closes a home's watch, the daemon exiting leaves it). The repro loop passed 12 of 12 twice.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
