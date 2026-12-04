ID: SC-10
Status: wontfix
Status was: built, on branch
Type: bug
Created: 2026-10-26
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# A monitor's check runs in an isolate that reaches only api

**Why**: SC-08 judges every `api.run` as the Worker's own call, but the check's source is still built with `new Function` in the station process. The name refusal and shadowing added on 26 Oct (1522bf14b, 30b2d13b2) catch the names written out and quoted, and reviewers showed what they cannot catch: a property name built at run time, `api.log["con"+"structor"]("return process")()`, returns the host Function and through it `process`, `Bun.spawn` and global `fetch`, skipping the judge. Three automated security reviews said the same: a denylist is hardening, not a boundary. `docs/worker-monitors.md` says so in plain words today.

**What**: A check runs where the daemon's globals do not exist: a `bun` subprocess with a stripped environment, or a Worker, that sees only a serialized `api` (run, fetch, log, previous, now, signal) over message passing; the judge stays on the station side. The same source, the same timings, the same 4 KiB data cap; a probe with a computed `constructor` key fails without reaching a process. `api.fetch` is judged on the same side as `api.run` once the gate has a web verb.

**How**: Reuse what Tend already has for running station code apart from the daemon (the station activation and the managed command runner) rather than a new VM; keep `compileMonitor`'s add-time refusals as the fast, friendly layer. The runner's `attempt` and `keep` keep their shape; only where the check executes changes. Measure the per-tick cost before and after on the status-board check (55 runs an hour).

**Ref**: `examples/stations/brian/lib/monitor-runtime.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `examples/stations/brian/docs/worker-monitors.md`, `docs/adr/2026-10-09-permission-gate.md` section 7; reviewer probes in the 26 Oct follow-up workflow journal

**Now**: First step of the 26 Oct amendment: the same isolate runs saved programs for `code.run` (SC-03) and monitor checks. Build the isolate in core, offered to stations through the SDK, and move monitor checks onto it; the gate owns any verdict cache so it can invalidate it (26 Oct push review).

**Toward Tendy**: A scarf monitor that every sprout runs must be a boundary, or a lock press hands a scarf the daemon's reach.

## Comments

- 26 Oct, core built: `apps/daemon/src/isolate/` runs a source in a child of the daemon's own executable (`--tend-isolate`), env `{}`, cwd `/`, in a fresh `node:vm` realm with `ShadowRealm`, `console`, `WebAssembly`, `SharedArrayBuffer` and `Atomics` removed and no dynamic-import callback; `api` is a JSON-line bridge to the caller's handlers; timeout kill, 64 KiB line cut, stopped with the activation. Stations reach it as `tend.isolate.run` (handle-only). A subprocess, not a Worker: a Worker shares the daemon's process. Monitors are not moved onto it yet.
- 26 Oct, review follow-ups: handlers get `(args, { signal })` and the signal aborts when the run ends; a run is cut past 128 api calls; the child starts under `ulimit -t` so a busy run ends after a hard daemon crash. `docs/architecture.md` says what a realm escape reaches: the user's files, network and shell, outside the gate, not the daemon's memory. No OS sandbox yet; accepted until `code.run` runs agent code in the isolate.
- 2026-10-26, condition met: `code.run` now runs agent-written programs in the isolate, which ends the acceptance above. Ruled by Brian, 26 Oct: no OS sandbox in this feature. An OS boundary was built (61fa32e9a) and reverted the same day as scope explosion; sandboxing agent code is a concern of its own. The child has no OS boundary: it is a separate process with an empty environment, a sealed realm, a judged bridge, a timeout and output caps. Code that escapes the realm reaches what the daemon's user reaches. An OS boundary around agent code is a concern of its own, outside this feature (Brian, 26 Oct). The child now also starts under `ulimit -d` at 1 GiB (enforced on Linux, refused on macOS).
- 2026-10-26, SC-10b built: monitor checks run in the isolate (`tend.isolate.run`). `lib/monitor-runtime.ts` transpiles the source and hands the isolate the check plus a small in-realm `api`: `run`, `fetch` and `log` are bridge handlers on the Workers side (`api.run` judged by `permissions.judgeCommand` before it runs), `now` (the run's start on the station clock) and `previous` are values, `signal` never fires. The name denylist, the shadowing and the textual import refusal are gone; a parse error still refuses the add with the parser's words. The verdict cache moved into the gate: `call-gate.ts` keeps the checker's standing allow for a station's command by session, call and cwd, cleared when `agents.permissions` changes, a refusal is recorded for that session, or it leaves; Workers asks before every run. The Slack check builds its query with `encodeURIComponent` (no `URLSearchParams` in the realm). A run costs about 16 ms (median of 20, dev checkout) against well under 1 ms in process.
- 4 Dec: station app retired; in Gardens a listener's code runs in an isolate (`apps/daemon/src/isolate`).
