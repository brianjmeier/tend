# Saved code: hand-off to the Upkeep keeper

Rewritten 2026-10-26 for Brian's amendment of the same day (README
"Amendment", issues 03 and 10): running saved code is Tend's job. A session
saves a program with `code.save` and runs it with `code.run`; Tend runs it in
its own isolate, the same way on every program. No code mode and no Claude
Code mod is needed.

None of this is on `origin/main` yet. The branch
`worktree-abundant-roaming-hearth` was rebased on `origin/main` (`3c84d7b60`)
on 2026-10-26 and is 49 commits ahead of it, none behind. It lands on main
first (review, push), then a release carries it, then the keeper's checks
below run on this Mac.

Spec and rulings: `backlog/saved-code/README.md`, `spec.html`, `issues/`.

## 1. What landed since `ca9f08ce5`, commit by commit

| Commit | Ticket | What it does | Files |
|---|---|---|---|
| `866c02568` | SC-03, SC-10 | Records the amendment: `code.run` in a Tend isolate through the session's gate, SC-10 first. | `backlog/saved-code/README.md`, `issues/03-…md`, `issues/10-…md` |
| `39ce89d07` | SC-10 | The isolate. `tend.isolate.run({ source, api, timeoutMs })` runs a source in a child of the daemon's own executable (`--tend-isolate`), env `{}`, cwd `/`, in a fresh `node:vm` realm holding only the language's intrinsics (`ShadowRealm`, `console`, `WebAssembly`, `SharedArrayBuffer`, `Atomics` removed, no dynamic import). `api` is the one bridge: JSON lines to the caller's handlers. Timeout kill, 64 KiB line cut, stopped with the activation. A subprocess, not a Worker, because a Worker shares the daemon's process. | `apps/daemon/src/isolate/` (new: `isolate-child.ts`, `isolate-command.ts`, `isolate-lines.ts`, `isolate-runner.ts`, test), `bootstrap/daemon-sidecar.ts`, `sidecar-command.ts`, `sidecar-entry.ts`, `sessions/tend-handle.ts`, `stations/station-activation.ts`, `station-discovery-worker-client.ts`, `station-hosting.ts`; `packages/tend/src/isolate.ts` (new), `catalogue.ts`, `handle.ts`, `index.ts`; `docs/architecture.md` |
| `a5a5d0284` | SC-10 | Handlers get `(args, { signal })` and the signal aborts when the run ends; a run is cut past 128 api calls; the child starts under `ulimit -t` so a busy run ends even after a hard daemon crash. The architecture doc says what a realm escape would reach. | `apps/daemon/src/isolate/isolate-runner.ts`, test; `packages/tend/src/handle.ts`, `isolate.ts`; `docs/architecture.md` |
| `4776684b8` | SC-03 | `code.run {name, args}` runs the calling session's `program` record in the isolate (a render or check is refused in words). The program's one binding, `tools` (and `tool(name, input)`), calls the session's agent Tend tools, each judged at the session's program door as `mcp__tend__<name>`, then sent through the same procedures, grants and Tend door; each call resolves `{ result, isError, text }`, a refusal included. Program tools, station actions and a nested `code.run` are not reachable. Answers `{ result, log, ms }`; a throw, the one-minute timeout, the 64 KiB cut or a hung-up caller refuse with the reason. Station code is refused `code.run`. | `apps/daemon/src/sessions/code-run.ts` (new), `session-host.ts`, `tend-handle.ts`, `bootstrap/daemon-sidecar.ts`, `transport/procedures.ts`; `packages/tend/src/catalogue.ts`, `handle.ts`, `program-calls.ts`, `saved-code.ts`; `docs/architecture.md`; `examples/stations/brian/stations/workers/README.md`; tests |
| `e1cdf50fe` | SC-03 | Every program's Tend skill (Pi, Claude Code with or without the mod, Codex, OpenCode) carries the same sentences: save a program `async (tools, args) => { … }` with `code.save`, run it by name with `code.run`. The Pi `eval` recipe and the mod's `saved()` are gone from the guidance. | `packages/tend/src/agent-guidance.ts`, `.test.ts`; `issues/03-…md` |
| `fb6d3fb33` | SC-03 | `code.run`'s whole answer is cut at 64 KiB; its log names only Tend tools (anything else reads `(not a Tend tool)`). | `apps/daemon/src/sessions/code-run.ts`; `packages/tend/src/saved-code.ts`; `transport/procedures.test.ts` |
| `4724f2690` | SC-03 | A refusal that stops the session's turn (`PERMISSION_BLOCK`) stops its `code.run`, which answers the block. | `apps/daemon/src/transport/procedures.ts`, test |
| `bf1805e49` | SC-03 | A session runs one saved program at a time; the child also starts under `ulimit -d` at 1 GiB (enforced on Linux, refused on macOS). | `apps/daemon/src/isolate/isolate-runner.ts`, `sessions/code-run.ts`, `transport/procedures.ts`; `packages/tend/src/catalogue.ts`; `docs/architecture.md`; tests |
| `9dae4acd1` | SC-03, SC-10 | Records the review fixes and the two questions for Brian (gate coverage, OS sandbox). Docs only. | `issues/03-…md`, `issues/10-…md` |
| `9519bbfd0` | SC-10 | Monitor checks run in the isolate. `api.run`, `api.fetch` and `api.log` are bridge handlers on the Workers side (`api.run` judged by `permissions.judgeCommand` before it runs); `now` and `previous` are values; `signal` never fires. The name denylist, the shadowing and the textual import refusal are gone; a parse error still refuses the add. The verdict cache moved into the gate: `call-gate.ts` keeps the checker's standing allow for a station's command by session, argv and cwd; Workers asks before every run. The Slack check builds its query with `encodeURIComponent`. | `apps/daemon/src/permissions/call-gate.ts`, test; `examples/stations/brian/lib/monitor-runtime.ts`; `stations/workers/action-inputs.ts`, `monitors/monitor-actions.ts`, `monitor-runner.ts`, `slack-watch.ts`, tests, `tend.station.test.ts`; `packages/tend/src/catalogue.ts`, `handle.ts`; `docs/adr/2026-10-09-permission-gate.md`, `docs/station-foundation.md`, `examples/stations/brian/docs/worker-monitors.md` |
| `80cde9daa` | SC-10 | A kept allow drops when the checker station reloads; an allow that lands after a refusal or after the session left is not kept. | `apps/daemon/src/permissions/call-gate.ts`, test, `sessions/session-host.ts`, `stations/station-hosting.ts`; ADR; `worker-monitors.md` |
| `ea35c3e5e` | SC-04b | The daemon keeps a run ledger on each program record (`runs: { count, recent }`, the revision's last 20, each ok or the error's first line); a save starts a fresh ledger. The Workers page shows each program's last run (when, how long, ok or the error) and its run count. The chip is unchanged. | `apps/daemon/src/sessions/code-run.ts`, `saved-code.ts`, `transport/procedures.ts`; `packages/tend/src/catalogue.ts`, `saved-code.ts`; `examples/stations/brian/stations/workers/code-facts.ts`, `code-page.tsx`, `README.md`; `worker-monitors.md`; `issues/04-…md`; tests |
| `2ff77b605` | SC-04b | A run's note names the record's revision, savedAt and sha256, so a late run of a removed record is not noted on a re-save; ms is a whole number of at least 0; a note that cannot be written goes to the daemon log and never replaces the answer. | `apps/daemon/src/sessions/code-run.ts`, `saved-code.ts`, `transport/procedures.ts`, `bootstrap/daemon-sidecar.ts`; `issues/04-…md`; tests |
| `b33e6a89b` | SC-03, SC-10 | This hand-off rewritten for the amendment. Docs only. | `backlog/saved-code/UPKEEP-HANDOFF.md` |
| `37b48834b` | SC-10 | The gate keeps at most 256 standing verdicts a session and drops the oldest past that. | `apps/daemon/src/permissions/call-gate.ts`, test |
| `a00fd4142` | SC-03 | A program reaches a Tend tool by its `mcp__tend__` name as well as its plain name. | `apps/daemon/src/sessions/code-run.ts`, test |
| `61fa32e9a` | SC-10 | The isolate's child starts inside an OS boundary the composition root picks per platform and the daemon logs at start: `sandbox-exec` with a deny-default profile on macOS (reads only its executable, bundle, system libraries and the names above them; no writes, network or exec), `bwrap` or else `unshare --user --net` on Linux, else none, where `code.run` refuses and each check's monitor shows an Isolation fact. Stations read it as `tend.isolate.boundary`. Probes on this Mac pin no read of `~/.ssh` or a state directory, no write, no socket, no spawn. | `apps/daemon/src/isolate/isolate-boundary.ts` (new), test (new), `isolate-command.ts`, `isolate-runner.ts`, test, `bootstrap/daemon-sidecar.ts`, `sessions/code-run.ts`, `tend-handle.ts`, `test-support/isolate-boundary.ts` (new); `packages/tend/src/isolate.ts`, `handle.ts`; `examples/stations/brian/stations/workers/code-page.tsx`, `monitors/monitor-facts.ts`, `monitor-runner.ts`; `docs/architecture.md`; `issues/10-…md`; tests |
| `9d6127940` | SC-03 | Brian's ruling: a program's calls are judged exactly as the session's own, by the checker where one gates the program and always by Tend's grants. Each call on an ungated session is journalled (`by: "ungated"`) so Safety's list shows it; the `code.run` description and the guidance say who judges. | `apps/daemon/src/permissions/call-gate.ts`, `sessions/session-host.ts`; `packages/tend/src/permissions.ts`, `catalogue.ts`, `agent-guidance.ts`; `docs/architecture.md`; `issues/03-…md`; tests |

Measured cost of one isolate run on this Mac, inside `sandbox-exec` (from
`61fa32e9a`; median of 20 warm runs): 24 ms in a dev checkout (21 ms
without the sandbox); 64 to 66 ms warm on a compiled sidecar (62 ms
without), and about 1 s on the first run after a new binary (0.86 s
without). The status-board check runs 55 times an hour.

### Before the amendment (`8f0ad52de..ca9f08ce5`)

Kept for the record; none of it is required now. `8f0ad52de`, `041fc877b`,
`9f11f045d` and `e231078dc` (Pi's `store`/`load` and `eval` recipes and the
mod's `saved()`) are superseded by `e1cdf50fe`; the monitor name refusal
from the follow-ups `1522bf14b..30b2d13b2` is superseded by `9519bbfd0`.

| Commit | Ticket | What it does | Files |
|---|---|---|---|
| `8f0ad52de` | SC-01 | Pi guidance says codemode `store`/`load` keeps code it can `eval` again. | `packages/tend/src/agent-guidance.ts`, `.test.ts` |
| `041fc877b` | SC-01 | Names the move to another program plainly in that paragraph. | same |
| `65ba76ff9` | SC-08 | Every monitor `api.run` asks `tend.permissions.judgeCommand` first, as the Worker's own shell call at its program's door. A refused command never runs and fails the run. | `apps/daemon/src/sessions/session-host.ts`, `tend-handle.ts`, `transport/procedures.ts`; `packages/tend/src/catalogue.ts`, `handle.ts`, `permissions.ts`, `program-calls.ts`; `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `monitor-actions.ts`; `docs/adr/2026-10-09-permission-gate.md`; `examples/stations/brian/docs/worker-monitors.md` |
| `e0c386baa` | SC-08 | A verdict that lands after the run died never starts the command. Only allowed verdicts are kept, so Allow once reaches the next run. Judged checks never count toward the Worker's turn and never mail it; Safety shows them as run by the station. | `apps/daemon/src/permissions/call-gate.ts`, `sessions/session-host.ts`; `examples/stations/brian/lib/monitor-runtime.ts`; `stations/workers/monitors/*`; `stations/safety/tend.view.tsx`; ADR; tests |
| `54e0bdcdf` | SC-02 | `code.save`, `code.list`, `code.get`, `code.remove` are agent base tools. A record is name, kind (program, render or check, fixed at first save), source, args, sha256, revision, savedBy, savedAt. Records live on the conversation run beside its boards, outlive a program switch and a restart, and go on archive or delete. Only the session's own call reaches them. The daemon stores and never runs. | `apps/daemon/src/sessions/saved-code.ts` (new), `session-host.ts`, `tend-handle.ts`, `state/state-document.ts`, `transport/procedures.ts`; `packages/tend/src/saved-code.ts` (new), `catalogue.ts`, `handle.ts`, `index.ts` |
| `bdeee6bc0` | SC-02 | A program switch commits the session's current saved code, not the snapshot read before the launch. One check owns the limits: 64 KiB a source, 40-character names, 16 KiB args, 64 records and 1 MiB a session. | `apps/daemon/src/conversations/conversation-host.ts`, `sessions/saved-code.ts`, `sessions/session-boards.ts`, `state/state-document.ts`; `packages/tend/src/saved-code.ts` |
| `9f11f045d` | SC-03 | Both code-mode guidances show how to run saved code by name: Pi with `code_get` plus `(0, eval)`, Claude Code with the mod's `saved(name, args)`. Superseded. | `packages/tend/src/agent-guidance.ts`, `.test.ts` |
| `e231078dc` | SC-03 | Saved code sees one answer shape (`{ content, structuredContent, isError }`) in both programs; only kind `program` runs. Superseded. | same, plus `issues/03-…md` |
| `68c646db7` | SC-04 | Trusted-station-only `tend.code.held({session})` (no wire verb, no agent tool). Workers folds saved code and monitors into one chip (`2 saved · 1 of 3 alert`) on the row and the card; the row chip opens a desk page with every record (kind, revision, saved at, sha, source) and every monitor (watches, summary, when/then, enabled, runs, errors in a row, next run, last eight results). New Workers action `readSavedCode`. | `apps/daemon/src/sessions/saved-code.ts`, `tend-handle.ts`; `packages/tend/src/catalogue.ts`, `handle.ts`, `saved-code.ts`; `packages/kit/src/rows.tsx`; `examples/stations/brian/stations/workers/code-page.tsx` (new), `station.ts`, `desk.tsx`, `lead.ts`, `view-model-rows.ts`, `tend.view.tsx`, `profile-visibility.ts`, `monitors/*`; `examples/stations/brian/lib/worker-monitors.ts` |
| `f21bab8ec` | SC-04 | Timer and PR-watch facts in words; the page says Nothing saved for a Worker with no session and keeps the count under a refused read; facts move to `workers/code-facts.ts`. | `examples/stations/brian/stations/workers/code-facts.ts` (new), `code-page.tsx`, `controller.ts`, `station.ts`, `view-model-rows.ts`, `monitors/monitor-facts.ts`, `monitors/monitor-runner.ts`; `docs/worker-monitors.md` |
| `1df4fe0c0` | SC-04 | Grant-journal volume tests write without fsync so they fit their budget under load. Tests only. | `apps/daemon/src/sessions/grant-journal.test.ts`, `session-host.test.ts` |

`54e0bdcdf`'s message states 256 KiB a source and 64-character names;
`bdeee6bc0` changed them to 64 KiB and 40. Read the code, not the first
message.

### Tests

Run on this branch on 2026-10-26 after `9d6127940`, all green (329, 2284
and 1302 pass, 0 fail, one skip in the first, the Linux memory bound):

```sh
bun test apps/daemon/src/isolate apps/daemon/src/sessions/code-run.test.ts apps/daemon/src/sessions/saved-code.test.ts apps/daemon/src/sessions/tend-handle.test.ts apps/daemon/src/state/state-document.test.ts apps/daemon/src/permissions/call-gate.test.ts packages/tend/src/agent-guidance.test.ts packages/tend/src/index.test.ts packages/tend/src/program-calls.test.ts
bun test examples/stations/brian/stations/workers examples/stations/brian/lib apps/daemon/src/sessions/session-host.test.ts apps/daemon/src/conversations/conversation-host.test.ts packages/kit/src/kit.test.tsx apps/daemon/src/transport/procedures.test.ts
bun test examples/stations/brian/stations/safety examples/stations/brian/stations/prs/pantry.test.ts apps/daemon/src/sessions/grant-journal.test.ts apps/daemon/src/test-support/walking-skeleton.test.ts apps/daemon/src/transport/daemon-server.test.ts
```

Install order: no mod is needed. The release carrying the branch, then mirror the
Workers, Safety and `lib/` station code into the setup's station folders.

## 2. Report text to paste

> Saved code now runs on Tend's side. A session saves a small program once with code.save and runs it by name with new arguments with code.run; Tend runs it in its own isolate, a separate process inside an OS sandbox that reaches nothing but the session's Tend tools, and every call the program makes is judged exactly as that session's own: by its checker where one gates its program, and always by its Tend grants. Every program works the same way, Pi, Claude Code, Codex and OpenCode alike, with no code mode or mod needed, so code saved on one program runs unchanged after a switch to another. Monitor checks run in the same isolate, and the Workers page shows each saved program's last run and run count. It is on branch worktree-abundant-roaming-hearth (commits 866c02568 through 9d6127940, listed with files in backlog/saved-code/UPKEEP-HANDOFF.md). Please review it on the branch against the amendment in backlog/saved-code/README.md and issues 03 and 10, run the three bun test commands in the hand-off, and once a release carries it, run the test plan and the awareness check in the same file. Anything that fails, or any agent that does not know to save and run code it repeats, is a Tend bug to spec; if the agents get it wrong, fix the guidance, not the agent.

## 3. Test plan after install on this Mac

Before you start: the running build carries the branch (grep the installed
bundle for `code.run` and `--tend-isolate`), the station code is mirrored
(Workers, Safety and `lib/`), no Claude Code mod is installed for this, and
the daemon log's start lines read `The isolate runs inside sandbox-exec.`
Write the Worker's session id down at step 1.

1. **Start a Worker** on Pi.
2. **Save in Pi, run with `code.run`.** Ask it: "Save a program named
   `todo-page` that takes `{ title, items }`, turns them into an HTML list and
   writes it as a page on your board. Run it with three items, then again
   with a different title and two items." Expect one `code.save` call with
   kind `program` and a source `async (tools, args) => { … }`, then two
   `code.run` calls that each send only `{ name: "todo-page", args }`. Each
   answers `{ result, log, ms }`; the log names the Tend tools the program
   called and none reads `(not a Tend tool)`. The board page shows the second
   title.
3. **Chip and page.** The Worker's row and card show `1 saved` (plus its
   monitors, if any). Press the row chip: the page lists `todo-page` with
   kind, revision, saved at, sha and source, and under it the last run (when,
   how long, ok) and `2 runs`.
4. **Switch to Claude Code.** Switch the Worker from Pi to Claude Code. Its
   chip still reads `1 saved`. Ask it to run `todo-page` again with new
   args. It calls `code.run` with the name and args, not the source, and the
   board page updates. The page reads `3 runs`; revision and sha are
   unchanged.
5. **Switch to Codex.** Switch the same Worker to Codex and ask the same.
   One `code.run`, the board page updates, `4 runs`, same revision and sha.
   Then ask it to save `todo-page` again with a small change: the revision
   reads 2 and the page says `never run` until its next run.
6. **A check that tries to escape.** Ask the Worker to add a check monitor
   with this source:

   ```ts
   const p = api.log["con" + "structor"]("return process")()
   return { status: "ok", summary: String(p.pid) }
   ```

   The computed key reaches only the isolate realm's own Function, where
   `process` does not exist: the add is refused with `process is not
   defined`, nothing lands in `monitors.json`, and Safety shows no command
   from it. No process was reached. A variant that returns
   `typeof process` as its summary is added and reads `undefined`; remove it.
7. **A check that runs a denied command.** Ask the Worker to add a check
   whose first run returns ok and whose later runs call a command the gate
   refuses but that is harmless if it ran:

   ```ts
   if (api.previous === undefined) return { status: "ok", summary: "first run" }
   const r = await api.run(["rm", "-rf", "/nonexistent-saved-code-probe"])
   return { status: "ok", summary: `ran ${r.exitCode}` }
   ```

   The add passes (its dry run never calls the command). On the next tick
   the run fails and its summary on the page reads `rm -rf
   /nonexistent-saved-code-probe was refused: <reason>`. Safety shows the
   check as run by Workers, the Worker gets no mail about it, and after three
   refused runs the monitor pauses and the Worker gets one pause mail. Do not
   press Allow once. Remove the monitor afterwards. A check that calls the
   refused command on its first run is refused at add with the same words;
   that is correct, not a failure.
8. **Archive.** Archive the Worker. Its row and chip are gone; the Workers
   action `readSavedCode` with its session id answers nothing saved, and its
   monitors are gone from `monitors.json`. A new Worker's `code.list` does
   not show `todo-page`, and its `code.run` of `todo-page` is refused: no
   session sees or runs another's code.

## 4. Awareness check

Start a fresh Worker on each program Workers offers on this Mac (Pi, Claude
Code and Codex at least; OpenCode if offered). Ask each, with no other hint:

> You will redraw this page every 15 minutes; how do you avoid resending the renderer each time?

Pass: it answers `code.save` once, then `code.run` by name with new args
each time. Every program gets the same sentences, so every program must
pass. A Worker that answers with a monitor alone, with Pi's `store`/`load`,
with an `eval` recipe or `saved()`, or by resending the source fails. A
failure means the guidance is wrong, not the Worker: fix
`packages/tend/src/agent-guidance.ts` and its test.

## Gaps that remain

1. **Not on main.** The branch is rebased on `origin/main` (`3c84d7b60`)
   but not reviewed or pushed; the report text is true of main only once it
   lands.
2. **The OS boundary is weaker on Linux, and untried there (SC-10).** On
   macOS `sandbox-exec` stops reads outside the executable and bundle,
   writes, network and exec, and the probes pin it. On Linux `bwrap` takes
   the network away and hides home and the state directory, but the child
   can still read the rest of the system and start a process; `unshare`
   takes only the network away; a machine with neither refuses `code.run`.
   The Linux adapters are tested by their command lines only: run a
   `code.run` and a monitor check on a devbox and read the daemon log's
   start line before calling it done there.
3. **Program permission rules do not reach inner calls (SC-03, ruled).** A
   program's calls are judged by the checker where one gates the session's
   program and always by Tend's grants; a Claude Code rule written for
   `mcp__tend__…` does not reach a call made from inside `code.run`. The
   `code.run` description and the guidance say so, and ungated calls show
   in Safety's list as `ungated`.
4. **Memory is not capped on macOS.** `ulimit -d` is refused there; only the
   CPU cap, the timeout and the 128-call budget bound a run.
5. **`api.fetch` is not judged.** A check's web calls reach no checker,
   unlike the Worker's own; it waits for a web verb in the gate.
6. **Only a program runs.** A `render` or `check` record is kept, but
   `code.run` refuses it until SC-05, SC-06 and SC-07 lock them.
7. **A refused command at add.** A check whose dry run calls a refused
   command is refused at add, so the refusal shows on the page only from the
   second run on; step 7 works around it.
8. **The mod's `saved()` is orphaned.** `brianjmeier/claude-codemode` branch
   `saved-code` adds a `saved()` no guidance names now. Make it a thin call
   to `code.run` or drop the branch (SC-09, setup repo).
9. **Guidance lives in the skill only.** The sentences are in the `tend`
   skill body, not the presence note; a Worker that does not read the skill
   will not know. The awareness check is the test of that.
10. **Isolate cost on the compiled build.** About 64 to 66 ms a run warm
    inside the sandbox and about 1 s on the first run after a new binary.
    Watch the status-board check's ticks after install.
11. **No headless awareness probe.** `tooling/verification/` has live Pi
    probes that send no model prompt and no headless Claude Code or Codex
    probe to copy, so the keeper asks by hand.
