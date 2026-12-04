# Skeptic: red-team of the architecture candidates (at 778123d)

The test I applied to each candidate: does it concentrate complexity, or only move it into port wiring? Several candidates count two deliberately different behaviours as one duplicated behaviour, and two contain factual errors.

## 1. One call pipeline in `packages/tend`: drop as framed
- The shared code is about 15 lines: the `validateToolInput`/`InputShapeRefused` block (`runtime/index.ts:295-302`, `tend.ts:560-567`). `deadlineWords` is already shared (`tend.ts:286`). Commit `815ed20` fixed the drift by sharing words, not a pipeline.
- The rest of the two paths differ on purpose:
  - The daemon has a person path through `checker.check` and a gate that can answer `pending` (`runtime/index.ts:349-360`). It also has abort and stop handling, crash reporting, and a `held` span.
  - The fake's `forkWaitRefusal` (`garden.ts:695`, `:1030`) stands in for a daemon whose forking Tendy is simply asleep (`tendies/index.ts:1367`). The fake has no program to put to sleep.
  - `admit` is a port in the daemon (`compose.ts:606`) and a plain function with the roster in the fake.
  - Recording happens in `called` (`runtime:378`) in the daemon and in `recordedCall` in the fake.
- A `callThrough` with six or more ports holds mostly its own parameters, so it fails the deletion test.
- It would also add a concept to the exported SDK (`packages/tend/src/index.ts`, pinned by `sdk.signature.ts`).
- The owner already chose the remedy for this kind of drift: AFTER-266 says "put each as a rule in `contract.ts`, which runs on both".
- One drift is worth a contract test: on an unknown call, the `closest` list comes from the caller's role tools in the daemon (`runtime:345`) but from all calls in the fake (`garden.ts:1033`).

## 2. Caller guards once in `openTend`: the one I endorse, scoped
- The claim is real, but the table overstates it. Its counts include import lines. Each constant has about one guard per adapter, for example `ROLE_TAKEN` at `runtime:584-585` and `garden.ts:816`.
- Some adapter guards can never fire:
  - `handing` already refuses non-Tendy callers (`tend.ts:423`), so the daemon's `HANDED_BY` guards (`runtime:566-567`) are unreachable from `openTend`.
  - The same holds for `give`, `trouble` and `propose`. Each is checked in both `openTend` and the host.
- Those dead branches are the need, so this adds no new concept.
- Order matters. A guard must move to the exact point where `host.x` is called today: inside `spelled`/`act`, and after `resultRefusal` and `KEEP_SAYS_SOMETHING`. Otherwise a supervisor sending a malformed role or outcome gets `denied` where it got `invalid` today.
- The fake checks `brokeOnce("changeRole")` before its guard (`garden.ts:1088`), and that test order must hold.
- Ripple from narrowing about 10 `Host` methods to a Tendy-typed caller:
  - the daemon host and the fake host;
  - `tests/by-hand/push-pr.ts:104`;
  - the proxy hosts in `tend.test.ts`, `toolkits/push/index.test.ts` and `tests/tracer/upkeep-backlog.test.ts`, which compile through casts.
- The candidate says nothing calls `host.*` directly. That is slightly wrong: `listeners/index.ts:185` calls `on.host.call`. That call is unguarded, so it does not matter here.
- Diff: about 150-250 lines.
- Safety net: the contract runs on both the fake and the daemon bench, plus `runtime/call.test.ts`. The words do not change.
- I judge it safe now on two conditions: the guard order is preserved site by site, and `check-types`, `check-deps` and the contract suites all pass.

## 3. Roster store: ticket
- The evidence misreads the code. The candidate says line 1443 clears handed, missed and fork by hand instead of using `keptFor`. Line 1443 is `end`: the ended record keeps its board, draws, comments, pressed and forkedFrom for the archive and for restore. `keptFor` (`:405`) wipes all of them, and only on forget (`:1572`). These are two behaviours, not one broken invariant.
- The `own` writer appears only at the Home-move sites (`1123`, `1135`, `1147`, `1225`). That is a property of the Home move, not a silent mix.
- Cost: 400-500 moved lines in the hottest file (9 of 50 commits) while other worktrees edit it. The conflict risk is high and the gain is modest.

## 4. Home module: drop for now
- The claim "the import cycle goes" is false:
  - `index.ts:115` imports only `./home-rule`.
  - `home-move.ts:11` imports `./index`.
  - Nothing in `index.ts` imports `home-move`.
- What remains is words living in two files, plus a cache of the Home marks. The cache is a performance change, which falls under candidate 5's ruling.

## 5. Indexed roster view memoised per pulse: ticket, measure first
- FD-R552/R553: "let's just do 1 for now and see". AFTER-282 (done) set the method: measure on the bench, cheapest first. It lists what is left as "not measured".
- This candidate is read in code and not measured.
- Memoising on `changes.sequence()` is a correctness risk, because the in-flight `launching` and `relaunching` maps are not part of the record.
- Classifying each of about 40 compose sites as `here` or `shown` would change what some callers see, for example `standing` at `compose.ts:373`. That is a product change, not a refactor.

## 6. One serial primitive: ticket as a question for the owner
- The four identical copies are real (`palette:29`, `gives:53`, `attached:86`, `asks:352`), but they total about 15 lines.
- `backlog/effect-runtime/spec.md:27` assigns queues to Effect. A plain-TypeScript helper would codify the opposite choice without his word.
- The keyed maps differ in their semantics, as the candidate itself admits.

## 7. Continue rule shared: ticket
- The app reads `lastRead(hosting)?.interrupted` (`conversation.tsx:728`). The daemon reads `entry.interrupted` (`tendies/index.ts:2084`). Those are different sources, possibly on purpose.
- Fixing it is a protocol change and touches presses, which the render-layer plan owns.

## 8. Shrink `Tendies`: drop
It is a roadmap, not a change.

## Verdict
- **Implement now, autonomously:** only **#2**, in the narrow form above. It removes duplicated and unreachable guards, adds no concept and keeps every word. Order-preservation is the one trap, and the contract suites catch it on both implementations.
- **Backlog tickets for the owner:**
  - #5, measured first under FD-R552;
  - #6, the Effect-or-plain question;
  - #7;
  - #3, but only if a measured or concrete persistence bug appears;
  - a contract test for the `closest`-list drift found under #1, which fits AFTER-266.
- **Drop:**
  - #1, as a shared pipeline;
  - #4, whose premise is wrong;
  - #8.
- Line counts were not a reason for any verdict.

## Rebuttal round

**(a) The push/squash drift: conceded, it is real.**
- The daemon refuses a non-Tendy caller with `noWorktree` (`runtime/index.ts:626-627`, words at `:213`).
- The fake has no guard. Its `push` (`garden.ts:1251-1257`) records the push and answers `pushed`, and its `squash` (`:1258-1261`) answers a sha.
- `openTend` guards only the person (`notThePerson`, `tend.ts:535-536`), so a supervisor or toolkit hand reaches the fake unguarded.
- Aligning the fake is an acceptable change. The fake is the daemon's contract twin, and AFTER-266 already rules that it must not answer what the daemon never does. The only fake test that pushes is `garden.test.ts:691`, and it wears a role, which makes the caller a Tendy, so it should stay green.
- Add the contract case "a supervisor's push is refused" so the drift cannot return.
- Out of scope, for AFTER-266: the fake also answers `pushed` for a Tendy that holds no worktree (`own === undefined`).

**(b) #1 narrowed: it passes the deletion test, narrowly.**
- `settleTool` puts one real behaviour in one place: decoding, the deadline, a throw becoming `unreachable`, and optional abort and crash reporting. My objection was to a pipeline with six ports, not to this.
- Three risks would make it a behaviour change:
  1. **Microtask order.** The SDK's async wrapper runs the tool synchronously up to its first `await`. The daemon's `Promise.resolve().then` defers it one microtask. Fake tests that check side effects before awaiting could flip.
  2. **Timer form.** `within` versus `sleep` plus `over.abort()` leaves different pending timers on a ManualClock.
  3. **Crash reporting.** Crash suppression must keep reading `opened.tend.signal`, not `watch.signal`.
- `UNWATCHED`, which reports nowhere and never aborts, matches what the fake does today.

**Final verdict**
- **#2 as advocated: implement.** Include the push/squash alignment and the contract case. Place each guard at the point where the host call sits today.
- **#1 narrowed: implement only as a second, separate landing after #2 is green.** Keep each side's current microtask and timer form unless the full suite proves the unified form changes nothing. If any test changes its answer, stop and file it as a ticket. Do not adjust the test.
