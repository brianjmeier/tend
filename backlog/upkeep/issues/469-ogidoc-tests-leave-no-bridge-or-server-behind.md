# UPK-469 — An Ogidoc bridge exits once its turns folder is gone, and the Ogidoc tests end every bridge and server they start

ID: UPK-469
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-666 (report 334). Every run of the Workers Ogidoc tests left a `sh …/ogidoc-workers-XXXX/ogidoc/bridge.sh …/turns/worker-1` behind. `BRIDGE_SCRIPT` (`examples/stations/brian/stations/workers/ogidoc/turns.ts`) looped until `turn-N.reply` or `turn-N.withdrawn` appeared, so once the test removed its temp folder neither could, and it started `sleep 0.2` five times a second forever. The fake Ogidoc in `ogidoc.test.ts` kept no handle on the agent child it spawned, and the live test's `ogidoc stop` is refused during the agent's turn, so its detached server outlived the test too. 112 bridges and three `ogidoc.js greet` servers piled up, with the Mac's load at 60–100 and unrelated suites timing out.

## What

- The bridge exits 1 as soon as its turns folder is gone. No time bound: a Worker's turn can rightly wait on a person for days, and the folder check already ends every orphan. A live turn still waits for its reply or withdrawal.
- The fake Ogidoc keeps every agent child it spawns; its `stop()` stops the HTTP server, sends SIGTERM, SIGKILLs any child still running after 1 s, and awaits each exit. Cleanup stops it before `rm(dir)`.
- The live test records the session's server pid from `ogidoc list --json`. Cleanup runs `ogidoc stop greet`, and when that is refused it ends the server through that pid (SIGTERM, then SIGKILL), before removing the temp folder.

Tests: `turns.test.ts` (a real `sh` bridge exits once its folder is deleted; a reply prints and exits 0; a withdrawal exits 1), `ogidoc.test.ts` (after cleanup no child the fake started is alive), `ogidoc-live.test.ts` (after cleanup during the Worker's turn the server pid is gone).

## Comments

- Landed in the commit carrying `R-666 · UPK-469`. The leaked processes already running on the Mac were left for Brian to end.
