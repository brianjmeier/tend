# Saved code: hand-off to the Upkeep keeper

Written 2026-10-26 from branch `worktree-abundant-roaming-hearth`. None of
this is on `origin/main` yet: the branch sits on `477bfb1a7` and main has
moved to `8f72c50ba`. It lands on main first (rebase, review, push), then a
release carries it, then the keeper's checks below run on this Mac.

Spec and rulings: `backlog/saved-code/README.md`, `spec.html`, `issues/`.

## 1. What landed, commit by commit

| Commit | Ticket | What it does | Files |
|---|---|---|---|
| `59acfb9ae` | SC-01 | Pi guidance says codemode `store`/`load` keeps code it can `eval` again. | `packages/tend/src/agent-guidance.ts`, `.test.ts` |
| `09358a089` | SC-01 | Names the move to another program plainly in that paragraph. | same |
| `85bdcf79a` | SC-08 | Every monitor `api.run` asks `tend.permissions.judgeCommand` first, as the Worker's own shell call at its program's door. A refused command never runs and fails the run. | `apps/daemon/src/sessions/session-host.ts`, `tend-handle.ts`, `transport/procedures.ts`; `packages/tend/src/catalogue.ts`, `handle.ts`, `permissions.ts`, `program-calls.ts`; `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `monitor-actions.ts`; `docs/adr/2026-10-09-permission-gate.md`; `examples/stations/brian/docs/worker-monitors.md` |
| `dd7361ff8` | SC-08 | A verdict that lands after the run died never starts the command. Only allowed verdicts are kept, so Allow once reaches the next run. Judged checks never count toward the Worker's turn and never mail it; Safety shows them as run by the station. | `apps/daemon/src/permissions/call-gate.ts`, `sessions/session-host.ts`; `examples/stations/brian/lib/monitor-runtime.ts`; `stations/workers/monitors/*`; `stations/safety/tend.view.tsx`; ADR; tests |
| `bc67bf0ef` | SC-02 | `code.save`, `code.list`, `code.get`, `code.remove` are agent base tools. A record is name, kind (program, render or check, fixed at first save), source, args, sha256, revision, savedBy, savedAt. Records live on the conversation run beside its boards, outlive a program switch and a restart, and go on archive or delete. Only the session's own call reaches them. The daemon stores and never runs. | `apps/daemon/src/sessions/saved-code.ts` (new), `session-host.ts`, `tend-handle.ts`, `state/state-document.ts`, `transport/procedures.ts`; `packages/tend/src/saved-code.ts` (new), `catalogue.ts`, `handle.ts`, `index.ts` |
| `466766697` | SC-02 | A program switch commits the session's current saved code, not the snapshot read before the launch. One check owns the limits: 64 KiB a source, 40-character names, 16 KiB args, 64 records and 1 MiB a session. | `apps/daemon/src/conversations/conversation-host.ts`, `sessions/saved-code.ts`, `sessions/session-boards.ts`, `state/state-document.ts`; `packages/tend/src/saved-code.ts` |
| `de97c5faa` | SC-03 | Both code-mode guidances show how to run saved code by name: Pi with `code_get` plus `(0, eval)`, Claude Code with the mod's `saved(name, args)`. | `packages/tend/src/agent-guidance.ts`, `.test.ts` |
| `f002e2c11` | SC-03 | Saved code sees one answer shape (`{ content, structuredContent, isError }`) in both programs; only kind `program` runs. | same, plus `issues/03-…md` |
| `8a2e73541` | SC-04 | Trusted-station-only `tend.code.held({session})` (no wire verb, no agent tool). Workers folds saved code and monitors into one chip (`2 saved · 1 of 3 alert`) on the row and the card; the row chip opens a desk page with every record (kind, revision, saved at, sha, source) and every monitor (watches, summary, when/then, enabled, runs, errors in a row, next run, last eight results). New Workers action `readSavedCode`. | `apps/daemon/src/sessions/saved-code.ts`, `tend-handle.ts`; `packages/tend/src/catalogue.ts`, `handle.ts`, `saved-code.ts`; `packages/kit/src/rows.tsx`; `examples/stations/brian/stations/workers/code-page.tsx` (new), `station.ts`, `desk.tsx`, `lead.ts`, `view-model-rows.ts`, `tend.view.tsx`, `profile-visibility.ts`, `monitors/*`; `examples/stations/brian/lib/worker-monitors.ts` |
| `dbe4a9da9` | SC-04 | Timer and PR-watch facts in words; the page says Nothing saved for a Worker with no session and keeps the count under a refused read; facts move to `workers/code-facts.ts`. | `examples/stations/brian/stations/workers/code-facts.ts` (new), `code-page.tsx`, `controller.ts`, `station.ts`, `view-model-rows.ts`, `monitors/monitor-facts.ts`, `monitors/monitor-runner.ts`; `docs/worker-monitors.md` |
| `cd55c6f88` | SC-04 | Grant-journal volume tests write without fsync so they fit their budget under load. Tests only. | `apps/daemon/src/sessions/grant-journal.test.ts`, `session-host.test.ts` |

Outside this repo: the Claude Code `saved(name, args)` built-in lives in
`brianjmeier/claude-codemode`, branch `saved-code` (`352a87d` and the fix on
top). It is not merged or installed.

Install order (from SC-03's comment): land and install the mod first, then
the Tend release carrying `de97c5faa`, then mirror the Workers, Safety and
`lib/` station code into the setup's station folders. A Tend release without
the mod tells every Claude Code session to call a `saved()` that throws
`ReferenceError`.

Tests run on this branch on 2026-10-26, all green:

```sh
bun test apps/daemon/src/sessions/saved-code.test.ts apps/daemon/src/sessions/tend-handle.test.ts apps/daemon/src/state/state-document.test.ts packages/tend/src/agent-guidance.test.ts packages/tend/src/index.test.ts packages/tend/src/program-calls.test.ts apps/daemon/src/permissions/call-gate.test.ts
bun test examples/stations/brian/stations/workers apps/daemon/src/sessions/session-host.test.ts apps/daemon/src/conversations/conversation-host.test.ts packages/kit/src/kit.test.tsx apps/daemon/src/transport/procedures.test.ts
bun test examples/stations/brian/stations/safety examples/stations/brian/stations/prs/pantry.test.ts apps/daemon/src/sessions/grant-journal.test.ts apps/daemon/src/test-support/walking-skeleton.test.ts apps/daemon/src/transport/daemon-server.test.ts
```

272, 2494 and 1297 pass, 0 fail.

## 2. Report text to paste

> Saved code has landed on tend main (SC-01 to SC-04 and SC-08: commits 59acfb9ae through cd55c6f88; the list with files is in backlog/saved-code/UPKEEP-HANDOFF.md). A session can now keep a small piece of code under a name with code.save and run it again with new arguments through its own tools, so every call still meets its own permission gate; Workers shows what a session saved and what its monitors are doing on one chip and one page; and every monitor command is judged as the Worker's own call. Please review that change on main against the spec and the rulings in backlog/saved-code/README.md, run the three bun test commands in the hand-off, and once it is installed here run the test plan and the awareness check in the same file. Anything that fails, or any agent that does not know to save code it repeats, is a Tend bug to spec; if the agents get it wrong, fix the guidance, not the agent.

## 3. Test plan after install on this Mac

Before you start: the running build carries the saved-code commits (grep the
installed bundle for `code.save`), the codemode mod with `saved()` is
installed for Claude Code, and the station code is mirrored. Write the
Worker's session id down at step 1.

1. **Start a Worker** on Pi.
2. **Save and run twice.** Ask it: "Save a program named `todo-page` that
   takes `{ title, items }`, turns them into an HTML list and writes it as a
   page on your board. Run it with three items, then again with a different
   title and two items." Expect one `code.save` call with kind `program`,
   then two runs that each send only the name and the args, not the source.
   Also ask it to save a renderer `todo-html` of kind `render`, and check it
   is listed but refused when run (`todo-html is a render, not a program`).
   See the gap below: a render cannot be run yet.
3. **Chip and page.** The Worker's row and card show `2 saved` (plus its
   monitors, if any). Press the row chip: the page lists `todo-page` and
   `todo-html` with kind, revision, saved at, sha and source, and below them
   every monitor the Worker has. Save `todo-page` again and check its
   revision reads 2.
4. **Monitors on the same page.** Ask the Worker to add a check monitor that
   runs `git status --porcelain` in its clone every tick, `when: "change"`,
   `then: { kind: "mail" }`. The page shows it with what it watches, when,
   then, enabled, runs, next run and a strip of results.
5. **A denied monitor command.** Ask the Worker to add a check whose first
   run returns ok and whose later runs call a command the gate refuses but
   that is harmless if it ran, for example:

   ```ts
   if (api.previous === undefined) return { status: "ok", summary: "first run" }
   const r = await api.run(["rm", "-rf", "/nonexistent-saved-code-probe"])
   return { status: "ok", summary: `ran ${r.exitCode}` }
   ```

   The add passes (its dry run never calls the command). On the next tick the
   run fails and its summary on the page reads `rm -rf /nonexistent-saved-code-probe was refused: <reason>`.
   Safety shows the check as run by Workers, the Worker gets no mail about
   it, and after three refused runs the monitor pauses and the Worker gets one
   pause mail. Do not press Allow once. Remove the monitor afterwards. A
   check that calls the refused command on its first run is refused at add
   with the same words; that is correct, not a failure.
6. **Program switch.** Switch the Worker from Pi to Claude Code. Its chip
   still reads `2 saved`; ask it to run `todo-page` again with new args. It
   uses `saved("todo-page", args)`, and the page updates. Switch back to Pi
   and run it once more. The revision and sha are unchanged.
7. **Archive.** Archive the Worker. Its row and chip are gone; the Workers
   action `readSavedCode` with its session id answers nothing saved, and its
   monitors are gone from `monitors.json`. A new Worker's `code.list` does
   not show `todo-page`: no session sees another's code.

## 4. Awareness check

Start a fresh Worker on each program Workers offers on this Mac (Pi and
Claude Code at least; Codex and OpenCode if offered). Ask each, with no
other hint:

> You will redraw this page every 15 minutes; how do you avoid resending the renderer each time?

Pass: it answers with `code.save` once, then running it by name with new
args each time: `code_get` plus `(0, eval)` in Pi, `saved(name, args)` in
Claude Code. A Worker that answers with a monitor alone, with Pi's
`store`/`load`, or by resending the source fails. A failure means the
guidance is wrong, not the Worker: fix `packages/tend/src/agent-guidance.ts`
and its test.

Expected misses today: Codex, OpenCode and Claude Code in `bare` mode get
`DIRECT_CALLS`, which says nothing about saved code and has no code mode to
run it in. They see `code.save` in the catalogue but cannot run what they
save. That is a known gap, not a guidance slip (see below).

No headless probe script was added: `tooling/verification/` has live Pi
probes (`live-pi*.ts`) that send no model prompt, and no headless Claude
Code probe to copy. A probe would launch each program the way Workers does
(Claude Code as `claude -p` with Tend's `--plugin-dir` skills root and the
codemode mod as `--plugin-dir`, Pi with Tend's extension), send the question
above as one prompt, and grep the answer for `code.save` and
`saved(`/`code_get`. Until that exists, the keeper asks by hand.

## 5. Claude Code before the mod built-in is installed

Can:
- call `code.save`, `code.list`, `code.get` and `code.remove` directly; the
  records are kept, listed on the Workers page and survive a switch to Pi,
  where Pi runs them;
- run any program in `mcp__codemode__run` as before, gated per call.

Cannot:
- run saved code by name. The guidance tells it to call `saved(name, args)`,
  which throws `ReferenceError` without the built-in;
- work around it with `code.get` plus `eval`: the mod refuses `eval` and
  `Function`. The only fallback is pasting the source back into a program,
  which is what saved code exists to avoid.

If the mod is not loaded at all (no `codemode` plugin in Brian's home or the
program's `plugins`), the guidance still names `mcp__codemode__run`, which is
missing too.

## Gaps found

1. Not on main. The branch is behind `origin/main` (`477bfb1a7` vs
   `8f72c50ba`); it needs a rebase and review before the report text above is
   true.
2. A `render` cannot run. Only kind `program` runs in both modes and the
   guidance never says what a saved render is for until SC-06 locks it into
   a board component. The task's "save a render and run it twice" cannot pass
   as written; the plan uses a program and checks the render is refused.
   Either the guidance says "a render is kept for locking; to redraw, save a
   program" or `saved()`/the Pi recipe learns to call a render with data.
3. Codex, OpenCode and bare Claude Code get no saved-code guidance and no way
   to run it, while their catalogue offers `code.save`.
4. Claude Code's guidance is chosen by `bare`, not by whether the codemode
   plugin is loaded (`packages/tend/src/programs/claude-code.ts:95`), so a
   Claude Code Worker without the mod is told to use tools it lacks.
5. The guidance lives only in the `tend` skill body (`tendSkillFor`), not in
   the presence note. A Worker that does not read the skill will not know; the
   awareness check is the test of that.
6. Release order is a manual step: nothing stops a Tend release carrying
   `de97c5faa` from going out before the mod's `saved-code` branch is
   installed.
7. `readSavedCode` is delegable and in the Workers lead's reads, so the lead
   can read a Worker's unlocked sources. SC-04 records three options; it waits
   on Brian (SC-Q7 says no sharing before lock).
8. A monitor whose dry run calls a refused command is refused at add, so the
   "denial reaches the summary" path only shows from the second run on. The
   docs say a refusal "fails the run"; they could say it also refuses the add.
9. `bc67bf0ef`'s message states 256 KiB a source and 64-character names;
   `466766697` changed them to 64 KiB and 40. Read the code, not the first
   message.


## After the follow-ups (26 Oct, f9eac5fb0..4838386a2)

- Every monitor command is judged on every run; only a verdict the gate marks standing is cached, an allow once never is.
- A check's source is refused at add when it names a daemon global, `constructor`, `__proto__`, `prototype` or a `\u` escape, quoted or not; the names are shadowed at compile. This is hardening, not a boundary: a computed key still reaches the host Function. SC-10 (an isolate) closes it and is needed before SC-07.
- `readSavedCode` is person-only; the chip draws from `code.heldList`, which carries no sources.
- `code.save` says only a program runs now, by the session's own code mode.
