# Saved code: hand-off to the Upkeep keeper

Rewritten 2026-10-26 for Brian's amendment of the same day (README
"Amendment", issues 03 and 10): running saved code is Tend's job. A session
saves a program with `code.save` and runs it with `code.run`; Tend runs it in
its own isolate, the same way on every program. No code mode and no Claude
Code mod is needed.

None of this is on `origin/main` yet. The branch is `saved-code`, head
`38f1f215e` with this hand-off's own commit on top of it (a commit cannot name
itself; `git log -1` shows it). It is rebased on `origin/main` (`e3cfb8f62`)
and 51 commits ahead of it, none behind. Unrelated backlog material that sat
on the earlier branch (`worktree-abundant-roaming-hearth`) now lives on branch
`backlog/tendy-specs`, outside this review. The branch lands on main first
(review, push), then a release carries it, then the keeper's checks below run
on this Mac.

Spec and rulings: `backlog/saved-code/README.md`, `spec.html`, `issues/`.

## 1. Every commit on `saved-code` since `origin/main`, oldest first

Branch `saved-code`, head `38f1f215e` plus this hand-off's commit (`docs(backlog):
the hand-off names branch saved-code and its head, lists every commit with
files, and agrees with issue 10 on cost`, `backlog/saved-code/UPKEEP-HANDOFF.md`).
The list is `git log --reverse origin/main..HEAD`; the ticket is the one the
subject names.

| Commit | Ticket | Subject | Files |
|---|---|---|---|
| `ef6f6d8b4` | — | docs(backlog): spec saved code as a session resource, with its brief and tickets SC-01 to SC-09 | `backlog/README.md`, `backlog/saved-code/README.md`, `backlog/saved-code/issues/01-pi-guidance-names-saved-code.md`, `backlog/saved-code/issues/02-saved-code-is-a-session-resource.md`, `backlog/saved-code/issues/03-code-modes-run-saved-code.md`, `backlog/saved-code/issues/04-saved-code-is-visible.md`, `backlog/saved-code/issues/05-lock-saved-code-into-a-kit.md`, `backlog/saved-code/issues/06-locked-render-is-a-board-component.md`, `backlog/saved-code/issues/07-locked-check-is-a-scarf-monitor.md`, `backlog/saved-code/issues/08-monitor-commands-meet-the-gate.md`, `backlog/saved-code/issues/09-one-saved-code-mechanism.md`, `backlog/saved-code/spec.html`, `backlog/tendy-path/saved-code-brief.md` |
| `99daef1fa` | — | docs(backlog): SC-04 also shows a session's monitors with status, runs, failures and last results | `backlog/README.md`, `backlog/saved-code/README.md`, `backlog/saved-code/issues/04-saved-code-is-visible.md`, `backlog/saved-code/spec.html` |
| `b1c32847e` | — | docs(backlog): record Brian's rulings on saved code, SC-Q1 to SC-Q8 | `backlog/saved-code/README.md`, `backlog/saved-code/issues/02-saved-code-is-a-session-resource.md`, `backlog/saved-code/issues/08-monitor-commands-meet-the-gate.md`, `backlog/saved-code/spec.html` |
| `d836f5bef` | — | feat(tend): tell Pi sessions codemode store/load keeps code they can eval again | `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/agent-guidance.ts` |
| `8a344c158` | — | fix(tend): name the move to another program plainly in the Pi store/load guidance | `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/agent-guidance.ts` |
| `f94271220` | SC-08 | feat(workers): judge every monitor command as its Worker's own call | `apps/daemon/src/sessions/session-host.test.ts`, `apps/daemon/src/sessions/session-host.ts`, `apps/daemon/src/sessions/tend-handle.ts`, `apps/daemon/src/transport/procedures.ts`, `docs/adr/2026-10-09-permission-gate.md`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/stations/prs/pantry.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-actions.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/handle.ts`, `packages/tend/src/index.test.ts`, `packages/tend/src/permissions.ts`, `packages/tend/src/program-calls.test.ts`, `packages/tend/src/program-calls.ts` |
| `3ba7e324e` | — | fix(workers): a monitor's judged command runs only while its run lives, and never as the Worker's own call | `apps/daemon/src/permissions/call-gate.test.ts`, `apps/daemon/src/permissions/call-gate.ts`, `apps/daemon/src/sessions/session-host.test.ts`, `apps/daemon/src/sessions/session-host.ts`, `apps/daemon/src/transport/procedures.test.ts`, `docs/adr/2026-10-09-permission-gate.md`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/lib/monitor-runtime.ts`, `examples/stations/brian/stations/safety/brian-said.test.ts`, `examples/stations/brian/stations/safety/brief.test.ts`, `examples/stations/brian/stations/safety/reviewer.test.ts`, `examples/stations/brian/stations/safety/tend.station.test.ts`, `examples/stations/brian/stations/safety/tend.view.test.tsx`, `examples/stations/brian/stations/safety/tend.view.tsx`, `examples/stations/brian/stations/workers/monitors/monitor-actions.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `packages/tend/src/permissions.ts` |
| `8a955ba69` | SC-02 | feat(sessions): a session keeps saved code next to its boards | `apps/daemon/src/sessions/saved-code.test.ts`, `apps/daemon/src/sessions/saved-code.ts`, `apps/daemon/src/sessions/session-host.test.ts`, `apps/daemon/src/sessions/session-host.ts`, `apps/daemon/src/sessions/tend-handle.ts`, `apps/daemon/src/state/state-document.ts`, `apps/daemon/src/test-support/walking-skeleton.test.ts`, `apps/daemon/src/transport/daemon-server.test.ts`, `apps/daemon/src/transport/procedures.test.ts`, `apps/daemon/src/transport/procedures.ts`, `examples/stations/brian/stations/prs/pantry.test.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/handle.ts`, `packages/tend/src/index.test.ts`, `packages/tend/src/index.ts`, `packages/tend/src/saved-code.ts` |
| `6058d428f` | SC-02 | fix(sessions): saved code outlives a switch that stands while it changes, with one owner for its limits | `apps/daemon/src/conversations/conversation-host-switch.test.ts`, `apps/daemon/src/conversations/conversation-host.ts`, `apps/daemon/src/sessions/saved-code.test.ts`, `apps/daemon/src/sessions/saved-code.ts`, `apps/daemon/src/sessions/session-boards.ts`, `apps/daemon/src/sessions/tend-handle.test.ts`, `apps/daemon/src/state/state-document.test.ts`, `apps/daemon/src/state/state-document.ts`, `backlog/saved-code/issues/02-saved-code-is-a-session-resource.md`, `packages/tend/src/saved-code.ts` |
| `064c6f350` | SC-03 | feat(tend): both code modes run a session's saved code by name through its own permission gate | `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/agent-guidance.ts` |
| `911b58981` | SC-03 | fix(tend): saved code reads Tend answers in one shape in both code modes and runs only programs | `backlog/saved-code/issues/03-code-modes-run-saved-code.md`, `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/agent-guidance.ts` |
| `9f2170544` | SC-04 | feat(workers): one chip folds a session's saved code and its monitors, and opens a page of both | `apps/daemon/src/sessions/saved-code.test.ts`, `apps/daemon/src/sessions/saved-code.ts`, `apps/daemon/src/sessions/tend-handle.test.ts`, `apps/daemon/src/sessions/tend-handle.ts`, `backlog/saved-code/issues/04-saved-code-is-visible.md`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/lib/worker-monitors.ts`, `examples/stations/brian/stations/prs/pantry.test.ts`, `examples/stations/brian/stations/workers/action-inputs.ts`, `examples/stations/brian/stations/workers/code-page.tsx`, `examples/stations/brian/stations/workers/controller.ts`, `examples/stations/brian/stations/workers/desk.tsx`, `examples/stations/brian/stations/workers/lead.test.ts`, `examples/stations/brian/stations/workers/lead.ts`, `examples/stations/brian/stations/workers/monitors/monitor-actions.ts`, `examples/stations/brian/stations/workers/monitors/monitor-facts.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-facts.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `examples/stations/brian/stations/workers/profile-visibility.test.ts`, `examples/stations/brian/stations/workers/profile-visibility.ts`, `examples/stations/brian/stations/workers/station.ts`, `examples/stations/brian/stations/workers/tend.station.test.ts`, `examples/stations/brian/stations/workers/tend.view.test.tsx`, `examples/stations/brian/stations/workers/tend.view.tsx`, `examples/stations/brian/stations/workers/view-model-rows.test.ts`, `examples/stations/brian/stations/workers/view-model-rows.ts`, `packages/kit/src/kit.test.tsx`, `packages/kit/src/rows.tsx`, `packages/tend/src/catalogue.ts`, `packages/tend/src/handle.ts`, `packages/tend/src/saved-code.ts` |
| `ca4daae3e` | SC-04 | fix(workers): monitor facts word timers and PR watches, the code page handles refusals and lost sessions, saved-code facts get their own module | `backlog/saved-code/issues/04-saved-code-is-visible.md`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/stations/workers/code-facts.test.ts`, `examples/stations/brian/stations/workers/code-facts.ts`, `examples/stations/brian/stations/workers/code-page.tsx`, `examples/stations/brian/stations/workers/controller.ts`, `examples/stations/brian/stations/workers/monitors/monitor-facts.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `examples/stations/brian/stations/workers/station.ts`, `examples/stations/brian/stations/workers/tend.view.test.tsx`, `examples/stations/brian/stations/workers/view-model-rows.ts` |
| `12324e274` | SC-04 | test(sessions): grant-journal volume tests write without fsync so 4,000 calls fit the 5s budget under load | `apps/daemon/src/sessions/grant-journal.test.ts`, `apps/daemon/src/sessions/session-host.test.ts` |
| `5002bcd0d` | — | docs(backlog): the Upkeep hand-off for saved code | `backlog/saved-code/UPKEEP-HANDOFF.md` |
| `2ed337304` | — | fix(workers): a monitor's check reaches only api: daemon globals are shadowed and refused by name at add | `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/lib/monitor-runtime.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.test.ts` |
| `03700a194` | — | fix(workers): judge every monitor command, so an allow once never becomes a standing allowance | `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/stations/workers/monitors/monitor-actions.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.ts` |
| `2febac048` | SC-02 | fix(workers): only the person reads a Worker's saved code, and the chip draws from a listing without sources | `apps/daemon/src/sessions/saved-code.ts`, `apps/daemon/src/sessions/tend-handle.test.ts`, `apps/daemon/src/sessions/tend-handle.ts`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/stations/prs/pantry.test.ts`, `examples/stations/brian/stations/workers/code-facts.ts`, `examples/stations/brian/stations/workers/lead.test.ts`, `examples/stations/brian/stations/workers/lead.ts`, `examples/stations/brian/stations/workers/station.ts`, `examples/stations/brian/stations/workers/tend.station.test.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/handle.ts` |
| `7d15461e0` | — | docs(tend): code.save says only a program runs now, and render and check records wait for a later lock | `packages/tend/src/catalogue.ts`, `packages/tend/src/index.test.ts` |
| `f2aabf470` | — | docs(backlog): saved code SC-01 to SC-04 and SC-08 are built on the branch; SC-01 is superseded by SC-03 | `backlog/saved-code/issues/01-pi-guidance-names-saved-code.md`, `backlog/saved-code/issues/02-saved-code-is-a-session-resource.md`, `backlog/saved-code/issues/03-code-modes-run-saved-code.md`, `backlog/saved-code/issues/04-saved-code-is-visible.md`, `backlog/saved-code/issues/08-monitor-commands-meet-the-gate.md` |
| `f9d6ec279` | — | test(workers): readSavedCode stands in the person-only ledger by ruling SC-Q7 | `examples/stations/brian/ui-actions-agent-callable.test.ts` |
| `3207cd0f0` | — | fix(workers): refuse a monitor that reaches the prototype chain by a quoted name or a \u escape, and keep only the gate's standing allows | `apps/daemon/src/permissions/call-gate.test.ts`, `apps/daemon/src/permissions/call-gate.ts`, `apps/daemon/src/sessions/session-host.test.ts`, `apps/daemon/src/sessions/session-host.ts`, `docs/adr/2026-10-09-permission-gate.md`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/lib/monitor-runtime.ts`, `examples/stations/brian/stations/workers/monitors/monitor-actions.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/permissions.ts` |
| `8d3aca443` | — | docs(backlog): SC-10 runs a monitor's check in an isolate; saved-code statuses and the hand-off after the follow-ups | `backlog/README.md`, `backlog/saved-code/README.md`, `backlog/saved-code/UPKEEP-HANDOFF.md`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md` |
| `867b5b5a5` | — | docs: record saved code in the Workers README, architecture and worker monitors | `docs/architecture.md`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/stations/workers/README.md` |
| `9af506b80` | — | docs(backlog): saved code runs on Tend's side: code.run in an isolate through the session's gate, SC-10 first | `backlog/saved-code/README.md`, `backlog/saved-code/issues/03-code-modes-run-saved-code.md`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md` |
| `6aa2a6cab` | SC-10 | feat(isolate): stations run agent code in a Tend-owned isolate that reaches only api | `apps/daemon/src/bootstrap/daemon-sidecar.ts`, `apps/daemon/src/bootstrap/sidecar-command.ts`, `apps/daemon/src/bootstrap/sidecar-entry.ts`, `apps/daemon/src/isolate/isolate-child.ts`, `apps/daemon/src/isolate/isolate-command.ts`, `apps/daemon/src/isolate/isolate-lines.ts`, `apps/daemon/src/isolate/isolate-runner.test.ts`, `apps/daemon/src/isolate/isolate-runner.ts`, `apps/daemon/src/sessions/tend-handle.test.ts`, `apps/daemon/src/sessions/tend-handle.ts`, `apps/daemon/src/stations/station-activation.ts`, `apps/daemon/src/stations/station-discovery-worker-client.ts`, `apps/daemon/src/stations/station-hosting.ts`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md`, `docs/architecture.md`, `examples/stations/brian/stations/prs/pantry.test.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/handle.ts`, `packages/tend/src/index.ts`, `packages/tend/src/isolate.ts` |
| `75af310ff` | SC-10 | fix(isolate): a run's handlers see it end, its api calls are budgeted, and the kernel caps a busy child | `apps/daemon/src/isolate/isolate-runner.test.ts`, `apps/daemon/src/isolate/isolate-runner.ts`, `apps/daemon/src/sessions/tend-handle.test.ts`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md`, `docs/architecture.md`, `packages/tend/src/handle.ts`, `packages/tend/src/isolate.ts` |
| `86ae88793` | SC-03 | feat(saved-code): code.run runs a session's saved program in Tend's isolate, as the session | `apps/daemon/src/bootstrap/daemon-sidecar.ts`, `apps/daemon/src/sessions/code-run.ts`, `apps/daemon/src/sessions/session-host.ts`, `apps/daemon/src/sessions/tend-handle.test.ts`, `apps/daemon/src/sessions/tend-handle.ts`, `apps/daemon/src/test-support/walking-skeleton.test.ts`, `apps/daemon/src/transport/daemon-server.test.ts`, `apps/daemon/src/transport/procedures.test.ts`, `apps/daemon/src/transport/procedures.ts`, `docs/architecture.md`, `examples/stations/brian/stations/prs/pantry.test.ts`, `examples/stations/brian/stations/workers/README.md`, `packages/tend/src/catalogue.ts`, `packages/tend/src/handle.ts`, `packages/tend/src/index.test.ts`, `packages/tend/src/program-calls.ts`, `packages/tend/src/saved-code.ts` |
| `b4b321069` | SC-03 | feat(guidance): every program learns the same two sentences: save with code.save, run with code.run | `backlog/saved-code/issues/03-code-modes-run-saved-code.md`, `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/agent-guidance.ts` |
| `7155883ec` | SC-03 | fix(saved-code): code.run's answer is bounded like a tool result, and its log names only Tend tools | `apps/daemon/src/sessions/code-run.ts`, `apps/daemon/src/transport/procedures.test.ts`, `packages/tend/src/saved-code.ts` |
| `cffc76796` | SC-03 | fix(saved-code): a refusal that stops the session's turn stops its code.run, which answers the block | `apps/daemon/src/transport/procedures.test.ts`, `apps/daemon/src/transport/procedures.ts` |
| `3939e3f14` | SC-03 | fix(isolate): a session runs one saved program at a time, and the child's data is bounded where the kernel enforces it | `apps/daemon/src/isolate/isolate-runner.test.ts`, `apps/daemon/src/isolate/isolate-runner.ts`, `apps/daemon/src/sessions/code-run.ts`, `apps/daemon/src/transport/procedures.test.ts`, `apps/daemon/src/transport/procedures.ts`, `docs/architecture.md`, `packages/tend/src/catalogue.ts` |
| `7e9c4e5cf` | SC-03, SC-10 | docs(backlog): code.run review fixes recorded; gate coverage and the OS sandbox wait for Brian | `backlog/saved-code/issues/03-code-modes-run-saved-code.md`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md` |
| `660ec0e28` | SC-10 | feat(workers): monitor checks run in Tend's isolate and reach only api; the gate keeps standing verdicts | `apps/daemon/src/permissions/call-gate.test.ts`, `apps/daemon/src/permissions/call-gate.ts`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md`, `docs/adr/2026-10-09-permission-gate.md`, `docs/station-foundation.md`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/lib/monitor-runtime.ts`, `examples/stations/brian/stations/workers/action-inputs.ts`, `examples/stations/brian/stations/workers/monitors/monitor-actions.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.test.ts`, `examples/stations/brian/stations/workers/monitors/monitor-runner.ts`, `examples/stations/brian/stations/workers/monitors/slack-watch.test.ts`, `examples/stations/brian/stations/workers/monitors/slack-watch.ts`, `examples/stations/brian/stations/workers/tend.station.test.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/handle.ts` |
| `938aca325` | SC-10 | fix(permissions): a kept allow drops when the checker reloads, and an allow that lands after a refusal or the session leaving is not kept | `apps/daemon/src/permissions/call-gate.test.ts`, `apps/daemon/src/permissions/call-gate.ts`, `apps/daemon/src/sessions/session-host.ts`, `apps/daemon/src/stations/station-hosting.ts`, `docs/adr/2026-10-09-permission-gate.md`, `examples/stations/brian/docs/worker-monitors.md` |
| `86dd3dcd3` | SC-04b | feat(workers): the saved-code page shows each program's last run and run count, from a run ledger the daemon keeps per record | `apps/daemon/src/sessions/code-run.ts`, `apps/daemon/src/sessions/saved-code.test.ts`, `apps/daemon/src/sessions/saved-code.ts`, `apps/daemon/src/transport/procedures.test.ts`, `apps/daemon/src/transport/procedures.ts`, `backlog/saved-code/issues/04-saved-code-is-visible.md`, `examples/stations/brian/docs/worker-monitors.md`, `examples/stations/brian/stations/workers/README.md`, `examples/stations/brian/stations/workers/code-facts.test.ts`, `examples/stations/brian/stations/workers/code-facts.ts`, `examples/stations/brian/stations/workers/code-page.tsx`, `examples/stations/brian/stations/workers/tend.station.test.ts`, `examples/stations/brian/stations/workers/tend.view.test.tsx`, `examples/stations/brian/stations/workers/view-model-rows.test.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/saved-code.ts` |
| `82810f2db` | SC-04b | fix(workers): a run's note names the saved instance, keeps no negative time, and never fails the run | `apps/daemon/src/bootstrap/daemon-sidecar.ts`, `apps/daemon/src/sessions/code-run.test.ts`, `apps/daemon/src/sessions/code-run.ts`, `apps/daemon/src/sessions/saved-code.test.ts`, `apps/daemon/src/sessions/saved-code.ts`, `apps/daemon/src/transport/procedures.test.ts`, `apps/daemon/src/transport/procedures.ts`, `backlog/saved-code/issues/04-saved-code-is-visible.md` |
| `cf31ac71a` | SC-03, SC-10 | docs(backlog): the saved-code hand-off follows the amendment: code.run in Tend's isolate, one test plan for every program | `backlog/saved-code/UPKEEP-HANDOFF.md`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md` |
| `1d9a7daa9` | SC-10 | fix(permissions): a session keeps at most 256 standing verdicts, dropping the oldest | `apps/daemon/src/permissions/call-gate.test.ts`, `apps/daemon/src/permissions/call-gate.ts` |
| `79f0486fa` | SC-03 | fix(saved-code): a program reaches a Tend tool by its MCP name as well as its plain one | `apps/daemon/src/sessions/code-run.test.ts`, `apps/daemon/src/sessions/code-run.ts` |
| `91c7d77ba` | SC-03 | fix(saved-code): a program's calls on a session no checker gates are journalled, and still need the session's grants | `apps/daemon/src/permissions/call-gate.test.ts`, `apps/daemon/src/permissions/call-gate.ts`, `apps/daemon/src/sessions/session-host.ts`, `apps/daemon/src/transport/procedures.test.ts`, `backlog/saved-code/issues/03-code-modes-run-saved-code.md`, `docs/architecture.md`, `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/agent-guidance.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/index.test.ts`, `packages/tend/src/permissions.ts` |
| `c1dc6e2e6` | SC-03, SC-10 | docs(backlog): saved code says Tend runs it in its isolate inside an OS boundary, judged as the session's own; hand-off hashes follow the rebase | `backlog/saved-code/README.md`, `backlog/saved-code/UPKEEP-HANDOFF.md`, `backlog/saved-code/issues/03-code-modes-run-saved-code.md`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md`, `docs/station-foundation.md`, `examples/stations/brian/docs/worker-monitors.md` |
| `e929a4b23` | SC-10 | docs: the isolate has no OS boundary; sandboxing agent code is out of this feature's scope | `backlog/saved-code/README.md`, `backlog/saved-code/UPKEEP-HANDOFF.md`, `backlog/saved-code/issues/10-monitor-checks-run-in-an-isolate.md`, `docs/station-foundation.md`, `examples/stations/brian/docs/worker-monitors.md` |
| `da9d3885a` | — | docs(backlog): the keeper's report text says what the isolate is | `backlog/saved-code/UPKEEP-HANDOFF.md` |
| `0bced7299` | — | test(conversations): the two saved-code switch tests stand beside the switch tests, not inside one | `apps/daemon/src/conversations/conversation-host-switch.test.ts` |
| `c0cb2e6a7` | SC-03 | feat(guidance): every program's presence says to save repeated Tend work with code.save and rerun it with code.run | `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/agent-guidance.ts` |
| `04e6f714f` | SC-03 | docs(tend): code.run and the skill name a run's limits: 128 calls to Tend, and a minute that includes up to 45 s per checker verdict | `apps/daemon/src/permissions/call-gate.test.ts`, `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/agent-guidance.ts`, `packages/tend/src/catalogue.ts`, `packages/tend/src/index.test.ts` |
| `66c3e417c` | SC-08 | fix(permissions): a command judged for a program with no shell reading answers a refusal with its reason instead of throwing | `apps/daemon/src/sessions/session-host.test.ts`, `apps/daemon/src/sessions/session-host.ts`, `packages/tend/src/program-calls.test.ts`, `packages/tend/src/program-calls.ts` |
| `7fef90df8` | SC-10 | docs(backlog): the hand-off calls the isolate a sealed realm, not an OS boundary, and its escape step claims only what the probes prove | `backlog/saved-code/UPKEEP-HANDOFF.md` |
| `38f1f215e` | — | docs(backlog): SC-01 says at the top of its body that SC-03 as amended supersedes it | `backlog/saved-code/issues/01-pi-guidance-names-saved-code.md` |

Superseded on the way: `d836f5bef` and `8a344c158` (Pi's `store`/`load`
recipe) and `064c6f350` and `911b58981` (Pi's `eval` recipe and the mod's
`saved()`) by `b4b321069` and `c0cb2e6a7`; the monitor name refusals of
`2ed337304` and `3207cd0f0` by `660ec0e28`. `8a955ba69`'s message states
256 KiB a source and 64-character names; `6058d428f` changed them to 64 KiB
and 40. Read the code, not the first message. The OS boundary around the
isolate's child was built and reverted before the rebase and is not on the
branch: sandboxing agent code is outside this feature (Brian, 26 Oct).

Measured cost of one isolate run on this Mac: 16 ms (median of 20 runs, dev
checkout, as `issues/10` records); 62 ms warm on a compiled sidecar, and about
0.9 s on the first run after a new binary. The status-board check runs 55
times an hour.

### Tests

Run on this branch on 2026-10-26 at `38f1f215e`, all green (3061 pass, 1 skip,
the Linux memory bound, 0 fail across 251 files), then `bun run check-types`,
`bun run check-deps` and `bun run check-station-rules`, all clean:

```sh
bun test packages/tend apps/daemon/src/sessions apps/daemon/src/permissions apps/daemon/src/isolate examples/stations/brian/stations/workers examples/stations/brian/lib
```

Install order: no mod is needed. The release carrying the branch, then mirror the
Workers, Safety and `lib/` station code into the setup's station folders.

## 2. Report text to paste

> Saved code now runs on Tend's side. A session saves a small program once with code.save and runs it by name with new arguments with code.run; Tend runs it in its own isolate, a separate process with an empty environment and a sealed realm (not an OS boundary) whose one bridge is the session's Tend tools, and every call the program makes is judged exactly as that session's own: by its checker where one gates its program, and always by its Tend grants. Every program works the same way, Pi, Claude Code, Codex and OpenCode alike, with no code mode or mod needed, so code saved on one program runs unchanged after a switch to another. Monitor checks run in the same isolate, and the Workers page shows each saved program's last run and run count. It is on branch saved-code (head 38f1f215e plus the hand-off commit, every commit listed with files in backlog/saved-code/UPKEEP-HANDOFF.md). Please review it on the branch against the amendment in backlog/saved-code/README.md and issues 03 and 10, run the bun test command in the hand-off, and once a release carries it, run the test plan and the awareness check in the same file. Anything that fails, or any agent that does not know to save and run code it repeats, is a Tend bug to spec; if the agents get it wrong, fix the guidance, not the agent.

## 3. Test plan after install on this Mac

Before you start: the running build carries the branch (grep the installed
bundle for `code.run` and `--tend-isolate`), the station code is mirrored
(Workers, Safety and `lib/`), and no Claude Code mod is installed for this.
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
   from it. A variant that returns `typeof process` as its summary is added
   and reads `undefined`; remove it. This shows only that these probes find
   no host object; the escape probes in `isolate-runner.test.ts` and
   `monitor-runner.test.ts` prove the same for the listed routes. Neither
   proves that no escape exists: `node:vm` is not a boundary, and code that
   escapes the realm reaches what the daemon's user reaches.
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

1. **Not on main.** The branch is rebased on `origin/main` (`e3cfb8f62`)
   but not reviewed or pushed; the report text is true of main only once it
   lands.
2. **No OS boundary around the isolate (SC-10).** The child has no OS boundary: it is a separate process with an empty environment, a sealed realm, a judged bridge, a timeout and output caps. Code that escapes the realm reaches what the daemon's user reaches. An OS boundary around agent code is a concern of its own, outside this feature (Brian, 26 Oct).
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
9. **The presence names it in one line.** Every program's presence says
   "Repeating Tend work? Save it once with code.save and rerun it by name
   with code.run."; the worked example and the limits are in the `tend`
   skill. On Pi and Claude Code the presence's code-mode rule still sends
   several calls to one code-mode run; the awareness check is the test of
   which wins.
10. **Isolate cost on the compiled build.** About 62 ms a run warm on a
    compiled sidecar and about 0.9 s on the first run after a new binary
    (16 ms in a dev checkout). Watch the status-board check's ticks after
    install.
11. **No headless awareness probe.** `tooling/verification/` has live Pi
    probes that send no model prompt and no headless Claude Code or Codex
    probe to copy, so the keeper asks by hand.
