# UPK-197 — A monitor's GitHub read is answered as it arrives, and a monitor can wake another session

ID: UPK-197
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-292. gilded-egret armed a check monitor running `gh pr view 3580 --json comments` to catch a "🚀 Preview live" comment. Every first run failed: "GitHub request github-… is still pending after 39999 ms", then "The monitor timed out after 58000ms", though the same read answers in seconds from a shell. Workers routes every `gh` argv through `routedGitHubRunner`, which files a GitHub request for PRs and polls it for the monitor's leftover budget; PRs answered such requests only inside its 30 s loop, one at a time, after the store opened. Its `then.act` also could not call `sessions.send` to wake its sub-Worker sunny-jaguar ("sessions.send names no action"): `then.act` goes through `actions.invoke`, which runs only `actions.<station>.<action>`.

## What

- `gitHubAnswererOf` (`lib/github-requests.ts`) answers PRs' pending GitHub requests one pass at a time, still through PRs' budgeted runner. PRs' loop starts its watcher once under `tend.manage`, and the watcher answers new requests every 500 ms. The 30 s pass answers through the same answerer, so no request runs twice.
- `MonitorThen` gains `{ kind: "wake", to, body }`. `addMonitor` refuses a target the caller may not mail: allowed targets are the caller itself, its supervisor, its own sub-Worker, or a Worker under the same supervisor. When the monitor fires, the runner delivers the body with `tend.sessions.send`. If delivery fails, the owner is mailed. `then.act` naming `sessions.send` is refused, pointing to `then.wake`. PR watches refuse `wake`. The addMonitor input, description and `monitor-guidance.ts` describe it.
- Tests: `github-requests.test.ts` (answered without a pass; never run twice), `monitor-runner.test.ts` (a gh read through PRs fits its budget; wake delivers to the sub-Worker; refused at add for a session the caller can't mail; act with sessions.send points to wake).

## Comments

- Landed in the commit whose trailer reads `R-292 · UPK-197`.
