ID: ST-36
Status: ready-for-agent
Type: task
Created: 2026-10-12
Priority: unprioritized
Blocked by: none (builds on the harness change in `feat/prs-ask-digest`)
Spec: [Stations](../spec.md)

# ST-36 — The PRs station's tests run the report action, not a stand-in

**Why** — A worker's report reaches the PRs station through the `report` action, and the action is what refuses a report the station cannot read: the wrong shape, a question that is a wall of prose, an ask with no board behind it. The station's harness does not run it — `testing/tend.ts` files the report one level below — so a rule enforced at the action is invisible to the 90 test files that exist to catch what it prevents, and one such rule was found only when Brian read a rail of prose in the live app. Brian decided on 2026-10-12 that the tests should run the action.

**What** — The PRs harness files through `actions.prs.report` itself: its caller check, its session→PR lookup, admission, and its mailbox write. A test that files a report a worker could not have filed — an ask with no board behind it, an assignment the store does not know — fails as the worker's call would fail, and the row shows the refusal. Deliberately out: any change to what the action enforces, and the other stations, which share the store-level harness idiom rather than this gap.

**How** — Running the action needs a station-level harness: a `Tend`-shaped fake the station accepts, plus a profile command runner that answers `gh`, because `stationIoFixture()` really spawns and `createPrsStation` builds its own store above the one the tests use. The filing convention moves with it: roughly 200 harness filings today name a session the store has not bound yet (tests file before the tick that binds it), and the action refuses those, so those fixtures bind the session first — the same `press` plus `tick` that `admission.test.ts` already uses. Reuse the shared settle seam (`reportOnto` with the board fact, from `ask-board.ts`). Runs alongside; never a gate on the station's other work.

**Ref** — [`testing/tend.ts`](../../../examples/stations/brian/stations/prs/testing/tend.ts) (the forge: `file`), [`station.ts`](../../../examples/stations/brian/stations/prs/station.ts) (the `report` action), [`docs/agents/issue-tracker.md`](../../../docs/agents/issue-tracker.md).

## Comments

- 2026-10-12 (agent, from the PRs ask-digest pass on `feat/prs-ask-digest`): the two sides, measured. A probe over the station's 91 test files that logged instead of failing found that of the reports the harness files, about 200 would fail admission as `unknown` — the session is not yet bound, because tests file before the tick that binds it — while 6 would fail shape validation (questions arming a press with no `head`, which a real worker could not file and which are fixed on that branch). That split is the whole argument: the 6 are fiction a station-level harness would catch, the 200 are the harness's filing convention.
- 2026-10-12 (agent): on that branch the harness files through the same settle seam the action calls (`reportOnto`), with `askDrawn` answered from its own `memoryBoard`, so shape, bounds and ask-drawn rules are visible in harness tests again — pinned by `testing/tend.test.ts`, where a worker's wall of prose now fails. What no test runs is the action's own three lines: `callerOf`, `subjectOfSession`, and `askDrawn: () => askIsDrawn(tend.board.read, caller.sessionId)`. Those three are this ticket's subject.
- 2026-10-12 (Brian): the tests should run the report action. Decided; the ticket becomes the work, not the discussion. The counterpart is that ai-sharing's worker skills still teach the old question shape (`review-pr/tend-mode.md`, `pr-fix-agent/SKILL.md`); they sync at merge, and the refusal teaches a worker that follows them in the meantime.
- 2026-10-12 (Brian): start this **after `feat/prs-ask-digest` merges** — the station-level harness lands cleaner on top of that branch's shared settle seam than beside it.
