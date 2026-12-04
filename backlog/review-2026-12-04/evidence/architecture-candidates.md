# Tend: candidates for deepening the architecture

Review done 2026-12-04, read-only, against the repository at `778123d` (tend 0.1.50).
The local clone is shallow, with 50 commits, all from 2026-12-03, so a deeper `git log --since=2026-11-20` was not possible. Hot spots in those 50 commits: `apps/daemon/src/tendies/index.ts` (9 touches), `compose.ts` and its test (8 and 9), `tendies/index.test.ts` (8), `machines/shown.ts` (5), `worktrees/*`, `turns/*`, `runtime/index.ts`, and `packages/tend/src/testing/garden.ts` with `contract.ts`. The newest commits are performance fixes for the roster ("every roster build is named", "the walk up a garden asks about one Tendy at a time") and a fix for words that had drifted ("the deadline words come from one place, so the fake garden and the daemon say the same"). Both are friction signs, and they point at candidates 1, 2 and 5 below.

The rules in `docs/agents/rules.md` that limit the proposals:
- IO is injected through `packages/world`.
- Literal unions are used over `string`.
- No optional fields and no defaults; use a discriminated union instead.
- Effect only inside the daemon, and the authoring surface stays plain.
- Role-specific behaviour never goes in core.
- `packages/` never imports from `apps/`.
- Line counts are information, never targets.

Every proposal keeps the existing refusal words exactly as they are.

---

## 1. One call pipeline that the daemon and the fake garden both run (Strong)

**Files**
- `apps/daemon/src/runtime/index.ts`: `runTool` at 294-330, `through` at 333-364, `toolFor` at 243-249.
- `packages/tend/src/testing/garden.ts`: `toolFor` at 575-580, `host.call` at 1027-1037, `supervised` and `release` at 895-912.
- `packages/tend/src/tend.ts`: `runToolOutcome` at 559-579.

**Problem.** Two hand-kept copies of the same pipeline:
- One call goes through admit, then the open-tool refusal, then `toolFor`, then the "no tool is called" refusal, then the gate or supervisors, then a run with a deadline.
- The daemon has one copy and the fake garden has the other. Input decoding plus the deadline is written twice: `runtime/index.ts:294-330` and `tend.ts:559-579` both do `validateToolInput`, catch `InputShapeRefused` and race a deadline.
- The two copies have already drifted:
  - Commit `815ed20` had to make the deadline words match.
  - The daemon cancels on an abort signal, reports crashes and wraps the call in a `held` span. `runToolOutcome` does none of this.
  - The daemon records `owing.made` and `recentCalls`. The fake records `madeAs` and `recordedCall` (`garden.ts:535` and `:1003`).
  - The fake checks `forkWaitRefusal` inside `host.call`. The daemon does that elsewhere.
- `toolFor` is the same 5 lines in both files: `runtime/index.ts:243-249` and `garden.ts:575-580`.

**Proposed solution.** Put one `callThrough` in `packages/tend` (plain TypeScript, no Effect):
- It owns the order of steps, the refusal words, input decoding, the deadline, the cancel signal and crash reporting.
- It takes a small set of ports: the roster read, the registry or holds, the gate, after-call recording, report, and spans.
- The daemon and the fake garden each become a thin adapter on that seam.

**Benefits.**
- Locality: an ordering bug or a wording bug is fixed in one place.
- Leverage: the 239 tests in `contract.ts`, starting with `calls()` at `contract.ts:214`, plus the 81 tests in `runtime/call.test.ts`, all exercise the same code instead of two copies.
- Two adapters make this a real seam, not a hypothetical one.
- The deletion test passes: deleting either copy and inlining the shared one removes code from both callers.

**Risk and cost.**
- Roughly 250-350 lines of diff across 3 files.
- One production call site (`through`, reached from `called`) and two in the fake (`host.call` and `onMachine`).
- Test impact is low: behaviour tests already pin the words.
- The real risk is the gate difference. The daemon has a person check plus a Safety `judge` that can come back "pending". The fake has only supervisors. The gate port therefore has to return the full union `allowed | refused(by) | pending`.

**Conflicts.** None. It is plain TypeScript in `packages/tend`, and the daemon keeps its signal and span adapters. It also follows the rule "When another module lacks what you need, change that module."

---

## 2. Caller guards ("who may ask") live once in `openTend`, not in each Host adapter (Strong)

**Files**
- `packages/tend/src/tend.ts`: `openTend`, around 480-555. The constants are at 297-320.
- `apps/daemon/src/runtime/index.ts`: the `host` object at 554-640.
- `packages/tend/src/testing/garden.ts`: the `host` object at 1026 and onward, plus 816 and 862.

**Problem.** The `Host` interface (66 lines, about 60 methods) is the seam between the SDK and the daemon. The guard that refuses a call because of who is calling is written into each adapter:
- Daemon example: `takeRole: asTendy(tend.caller, refused("denied", ROLE_TAKEN_BY_ITS_TENDY), ...)`.
- Fake example: `if (who.kind !== "tendy") return refused("denied", ROLE_TAKEN_BY_ITS_TENDY)`.
- Uses of each constant (tend.ts / runtime / fake):

  | Constant | tend.ts | runtime | fake |
  | --- | --- | --- | --- |
  | `ROLE_TAKEN_BY_ITS_TENDY` | 1 | 3 | 2 |
  | `RESULT_LEFT…` | 1 | 2 | 2 |
  | `NAME_PROPOSED…` | 1 | 2 | 2 |
  | `STANDING_SET…` | 1 | 2 | 2 |
  | `COMPACTED…` | 1 | 2 | 2 |
  | `PROPOSED…` | 3 | 3 | 3 |
  | `TOOLKIT_MOVES_OFF` | 1 | 2 | 2 |
  | `HANDED_BY_ITS_TOOLKIT` | 2 | 3 | 2 |

- Some guards run twice on the same call. `give` is checked in `openTend` (`tend.ts`, `give: caller.kind === "tendy" && madeBy.kind === "caller" ? … : refused(GIVEN_BY_A_TENDY)`) and again in the daemon host (`runtime/index.ts`, line just before `step:`).
- Others run only in the adapters. For example, `openTend.takeRole` at `tend.ts:489` does no caller check.
- Nothing calls `host.*` directly (I grepped). Every call goes through `openTend`.

**Proposed solution.**
- `openTend` applies each caller-kind and made-by guard before it calls `host.x`.
- The narrowed identity goes to the Host as a typed argument, for example the `TendyId` of a Tendy caller, so adapters stop re-deriving it.
- Adapters keep only the checks that need their own state, such as `chooserRefusal` or `reaches`.

**Benefits.**
- Locality: the rule that only a Tendy takes a role for itself is stated once, next to its words.
- Interface: the Host methods become narrower (they take the resolved Tendy), and both adapters lose about 25 `asTendy`/`if (who.kind…)` wrappers.
- Tests: every guard is tested once through the contract, not once per adapter.

**Risk and cost.**
- About 200-300 lines of diff.
- The `Host` type changes, so `bench.ts` and any other test hosts must follow.
- The answer wording stays identical, so behaviour tests stay green.
- A guard moves later in the order only if `openTend` already ran other checks first. Check each one, for example `compact`'s empty-keep check against its caller check.

**Conflicts.**
- FD-R426 ("keep all of those cases of not you / not the holder"): respected. The cases and words stay in the tool layer and only move up one level.
- "Whose thing something is stays in the tool": still true.

---

## 3. One roster store that owns the record map, the order and the INDEX part together (Strong)

**Files**
- `apps/daemon/src/tendies/index.ts`:
  - Codecs and loading at 328-527: `kept`, `found`, `keptAnew`, `homeNamedAnew`, `restingSince`.
  - In-memory state at 594-616.
  - Commit sites at 669, 854, 1045, 1123, 1135, 1147, 1322, 1443 and 1572.

**Problem.** The invariant that the `records` map, the `order` array, the `INDEX` part and each `keyOf(id)` part agree is kept by hand:
- Five sites write `INDEX` together with a record: start at 854, Home start at 1045, Home taken at 1123, Home dropped at 1135, forget at 1572.
- Each one then patches `records.set/delete` and `order.push/splice` itself (12 mutation sites).
- Two of them commit through `own`, the writer without the Home gate, and the rest through `writer`. That subtle difference is visible only by reading each line.
- The per-Tendy cascade `keptFor` (405) is applied at some sites but not at others. 1443, for example, clears handed, missed and fork by hand.

**Proposed solution.** Pull a `rosterStore` out of `tendies/` (still in the daemon):
- It owns decode and load (`found`/`keptAnew`), the in-memory map and order, and the `inTurn` writing chain.
- It exposes a few verbs: `add(record, parts)`, `replace(id, change)`, `remove(id, parts)` and `all/get`.
- Each verb commits the INDEX, the record and the parts in one go. The gated or ungated writer is an explicit discriminated argument, so the two cases cannot be mixed silently.

**Benefits.**
- Locality: the persistence invariant has one owner, and the restart-cut fixes of the last few days (`d342ca1`, `4e7bdb3`, `078ca83`) sit on top of a store whose state on disk and in memory cannot diverge.
- The store can be tested in isolation against the fake `Writer`: load refusal cases, a stray record, an id mismatch. Today these are reached only through the 6,654-line `index.test.ts` harness.
- `index.ts` loses about 200 lines of plumbing.

**Risk and cost.**
- About 400-500 lines moved, about 150 changed.
- Call sites are internal to `index.ts`. `openTendies` keeps its signature, so compose is untouched.
- Test impact: the existing `index.test.ts` is the safety net. Add a small `store.test.ts`.
- Risk: the `launching` map (in-flight records not yet committed, used by `keep()` at 676-689) must stay outside the store or be modelled explicitly.

**Conflicts.** None. IO stays injected through `Writer`. It is not a new concept, only a module boundary.

---

## 4. Home's move gets one module: its kept marks, its words and its step (Strong / Worth exploring)

**Files**
- `apps/daemon/src/tendies/index.ts`: types and codecs at 529-576, and `homeStarted` through `homeStartedOn` at 1018-1226 (about 260 lines).
- `apps/daemon/src/tendies/home-rule.ts` (171 lines): the pure `stepHome`.
- `apps/daemon/src/tendies/home-move.ts` (411 lines): the orchestration over the link.
- `apps/daemon/src/compose.ts`: the `homeGate` forward reference (`let homeGate = () => null`), around 263-265.

**Problem.** Moving Home bounces across three modules and a cycle:
- `home-move.ts` imports words and types from `./index` (line 11). `index.ts` imports from `./home-rule`.
- The words are split: `homeChoosesWords`, `homeAlreadyMovingWords` and `HOME_IN_A_TURN` are in `index.ts`; `homeNotMovingWords` and `leftUnheldWords` are in `home-move.ts`.
- There are two mark types: `Mark` in home-rule and `KeptMark` in index, which adds `keys` and `gave`. `index.ts` translates between them by hand (`markFrom` 1071, `markKept` 1104, `keptOf` 1109, `gaveOr` 549).
- `state()` (693) calls `heldMark()`, which calls `keptHomes()` and decodes the `roster/home` JSON part (twice in the legacy path). This happens for every Tendy, on every roster build, which is part of the CPU cost in candidate 5.

**Proposed solution.** One `home` module owns all of the following:
- `KeptHomes`, its codec and a decoded value cached per change.
- The mark translation and `homes()`, `homeMoving()`, `homeStill()`.
- All the Home words.

`stepHome` stays pure inside it. The roster keeps only two record operations, take and drop, ideally as calls on the store from candidate 3.

**Benefits.**
- Locality: one place to read the whole move.
- The import cycle goes.
- `home-rule.test.ts` (492 lines, pure) can also cover the kept-mark translation, which today is only reachable through the full harness (13 Home cases in `index.test.ts`).
- Caching the marks removes a JSON decode from each `state()` call.

**Risk and cost.**
- About 300-400 lines moved, about 100 changed.
- Call sites: `home-move.ts` uses `roster.homeStep/homeMoving/homeStill` 9 times, plus compose's `homeWritesGate` and `homeGated`.
- Risk: `tookHome` and `droppedHome` commit Home parts and roster records atomically through `own`. The new module must hand its parts to the store's commit, never commit on its own.

**Conflicts.**
- "Home is not special": no conflict. The move is a feature that exists today; this only gives it one home.
- Best done after, or together with, candidate 3.

---

## 5. Roster reads go through one indexed view, memoised per pulse (Strong; touches the hot path)

**Files**
- `apps/daemon/src/compose.ts`: 22 calls to `roster.roster()` and about 12 to `getTendy(showing.roster(), …)`, for example at 356, 374, 455, 487, 494, 542, 576, 636, 683, 690, 740, 752, 776, 840, 918-944 and 1210.
- `apps/daemon/src/runtime/ports.ts:17` (`rosterLookup`).
- `apps/daemon/src/machines/shown.ts`.
- `packages/tend/src/ports.ts:45` (`getTendy` is a linear `find`).
- `apps/daemon/src/tendies/index.ts`: 2163 (`rosterEntry` calls `state()` for each entry) and 2202 (`rosterNow`).

**Problem.** Asking about one Tendy builds the whole roster:
- Each `roster.roster()` maps every live record through `rosterEntry`, which runs `state()`. `state()` decodes the Home part, reads the fork part and asks conversations, waits and holds.
- `getTendy` then scans that list linearly. `TendyLookup.get` (`ports.ts:17`) does the same: `getTendy(roster(), id)`.
- Compose bypasses `lookup` and mixes two different rosters with no visible rule:
  - Local `roster.roster()`, for example `standing` at 373.
  - Near plus far `showing.roster()`, for example `tendyNamed` at 542 and `standsOn` at 740.
- The `?.name ?? … ?? "a Tendy no longer listed"` chains (542, 690, 708, 721) go against the rule "null objects over `?.` chains".
- The last two perf commits (`69c2faa`, `8cf7312`) fixed only two such sites. This is the pattern behind backlog issue 282 (the far daemon's main thread with no CPU left).

**Proposed solution.** Make `TendyLookup` the deep read of the roster:
- It is built once per pulse sequence, with a map by id.
- It offers `get`, `nameOf` (a null object, not `null`) and `gardenOf`.
- Its scope is explicit: there are two values, `here` and `shown`, chosen once at construction rather than at each call site.
- Compose's call sites move to it.

**Benefits.**
- Leverage: each read drops from O(n × state()) to O(1).
- Locality: the decision "local or everywhere" is made once per consumer, not per line.
- The `?.`/`??` chains go.
- A bench test already exists to prove it: `f459167`, "one pulse builds the roster as often with six Tendies as with one".

**Risk and cost.**
- About 150-250 lines, about 40 call sites, mostly mechanical.
- Risk: memoising on `changes.sequence()` is correct only if every roster-visible change calls `touched()`. Check `launching` and `relaunching` (the Tendies' in-flight maps) and far listings updates. A stale read inside one pulse would be a correctness bug, not a perf one.
- Each site has to be classified as `here` or `shown`. Some may be latent bugs today, for example `standing` at 373, which ignores far Tendies while `showing.gardenOf` includes them.

**Conflicts.** None. The read stays inside the daemon and no new concept reaches the agent.

---

## 6. One serial-chain and keyed single-flight primitive for the daemon (Worth exploring)

**Files**
- Serial chains written by hand (`x = x.then(work)` plus a catch): `tendies/index.ts:663` (`inTurn`) and `:2102`, `tendies/home-move.ts:163`, `tendies/routing.ts:72`, `palette/index.ts:30`, `gives/index.ts:54`, `attached/index.ts:87`, `asks/index.ts:353`, `state/index.ts:137`, `turns/index.ts:424` and `:547`, `machines/placer.ts:197`, `phone/devices.ts:65`, `phone/index.ts:214`, `mail/index.ts:131` (keyed).
- Keyed promise maps: `tendies/index.ts` 597 (`relaunching`), 598 (`awaiting`), 612 (`startingOver`), 613 (`goingBack`), 615 (`changing`) and 1461 (`settling`); `runtime/index.ts:234`, `machines/sign-in.ts:36`, `machines/applied.ts:36`, `runs/index.ts:113`.

**Problem.** About 15 copies of "run one at a time" and about 10 of "one in flight per key", with small differences that matter:
- Whether the error is swallowed before or after `work`: 1464 does `.catch(() => undefined).then(work)`; 663 does `writing = next.catch(…)`.
- Whether the key is deleted on settle.
- `changed` (1886-1892) does not serialise at all. It only tracks a promise that has already started, through `allSettled`.
- The same three-line chain is pasted at `bringBack` 1790-1792 and `goBack` 1801-1803.
- `serial` is copied word for word in `palette`, `gives`, `attached` and `asks`.

**Proposed solution.** One daemon primitive with two verbs:
- `queue()` returns `serial(work)`.
- `keyed<K>()` returns `inOrder(key, work)` and `once(key, work)`.

Its semantics are defined once: error isolation, deleting a key on settle, and an optional abort. Either Effect (a `Semaphore`, through the daemon runtime scope) or plain TypeScript can implement it behind that interface.

**Benefits.**
- Leverage: about 25 sites share one tested behaviour.
- Bugs of the "chain poisoned by a rejection" or "map entry leaked" kind are tested once.
- `tendies/index.ts` loses 6 maps and their cleanup code.

**Risk and cost.**
- Each conversion is small: about 150 lines total plus a test file.
- But each site's current semantics must be read before conversion. `changed`, for instance, is not a queue and must stay a tracker or be named as one.
- Do it in two steps: the 4 identical `serial` copies first (zero risk), then the `tendies` maps.

**Conflicts.**
- AGENTS.md: "Effect lives inside the daemon, where concurrency … is real". If it is built on Effect, it has to take a scope from the one runtime (`bun run check-runtime`).
- `backlog/effect-runtime/spec.md` names queues as Effect territory but predates the rebuild. Whether this primitive is Effect or plain TypeScript is a choice to raise with Brian, not to make here.

---

## 7. The rule for when "Continue" applies is computed once and shared by the daemon and the app (Worth exploring)

**Files**
- `apps/daemon/src/tendies/index.ts:2085-2092` (`carryRefusal`).
- `apps/app/src/conversation/conversation.tsx:728-731` (`cutOff` and `offered`).
- `apps/app/src/composer/composer.tsx`.

**Problem.** The app re-derives the daemon's rule:
- App: `(interruptedTurn && state === "idle") || state === "stoppedByDaemon"`, plus `asks.length === 0`.
- Daemon: `stoppedByDaemon` gives null; otherwise `idle && interrupted`, plus `waiting(entry) === null`.
- Commit `6380dcb`/`7f53790` had to collapse two app-side copies into one. The cross-wire copy remains, and any change to the daemon's rule silently diverges the press from the tool.

**Proposed solution.** The daemon publishes whether Continue applies as part of the Tendy's view model, as a discriminated value carrying the refusal words when it does not apply. The app keeps only its own local conditions (nothing pending, no box answer). An alternative is one pure function in `packages/protocol` that both import.

**Benefits.**
- Follows "one tool for the page and an agent" and "React renders plain daemon-client view models".
- The press and `tendies.continue` cannot disagree.

**Risk and cost.**
- About 60-120 lines, touching protocol, view and two app files.
- The protocol change needs the app and the daemon to ship together, which is already the norm.
- Low risk.

**Conflicts.** None. If anything, it moves code toward the rule "a press names a tool … only Tend draws it".

---

## 8. Strategic, large: shrink `Tendies` (80-method interface, 30 dependencies) and the fake garden (Speculative as a single change)

**Files**
- `apps/daemon/src/tendies/index.ts`: the `Tendies` type at 149-225 has 76 methods, and `TendiesOptions` at 119-147 has 28 dependencies.
- `packages/tend/src/testing/garden.ts` (1,823 lines).
- `packages/tend/src/testing/contract.ts` (4,772 lines, 239 tests).

**Problem.** `Tendies` is wide rather than deep:
- Its interface is nearly as large as the concept list.
- It mixes several concerns:
  - roster persistence (candidate 3)
  - Home move (candidate 4)
  - per-Tendy concurrency (candidate 6)
  - names and proposals (1655-1718)
  - conversation acts (1720-1805 and 2026-2097), many of them thin `withRun` wrappers that add a refusal before calling `conversations`
  - forks (894-981)
  - restore and forget (1470-1585)
- Separately, the fake garden is a second implementation of the daemon's Host semantics, kept honest by the 4,772-line contract. Each drift is found only when a contract test happens to cover it, and commit `815ed20` is one such case.

**Proposed solution.** No big-bang rewrite. Apply candidates 1-6 in order and then re-measure:
- Candidates 1 and 2 move shared semantics into `packages/tend`, so the fake shrinks toward pure state.
- Candidates 3, 4 and 6 leave `Tendies` as lifecycle orchestration over a store, a Home module and a lock.

A further split, for example conversation acts into their own module, should be decided only after that, by the deletion test.

**Benefits.** Each step is bounded and guarded by existing tests. The end state has a few deep modules instead of one 2,456-line closure with about 200 inner functions.

**Risk and cost.** Cumulative 1,500-2,000 lines over 4-6 landings. Done in one go, the risk is high: the 6,654-line `index.test.ts` harness depends on the shape of `openTendies`.

**Conflicts.** "Line counts are information, never targets". The aim is locality and leverage, not size.

---

## Not proposed, and why

- **`apps/daemon/src/link/index.ts` (1,012 lines)** is already deep: the small `Link` interface (21-28) hides framing, ping, redial, credential proof and answer caching.
- **`compose.ts` (1,285 lines)** is the composition root. Its size is wiring, and its `let` forward references (`calls`, `schedule`, `asking`, `homeGate`) are an expected cost. Candidates 4 and 5 remove some of its weight, and that is enough.
- **`packages/programs`**: there is one adapter per program over a shared contract (`contract.ts`, `fake.ts`), and the differences between adapters are real protocol differences.
- **`toolkits/pr`** has many small modules (`send.ts`, `hands.ts`, `reads.ts`), but they are toolkit-local, the deletion test does not clearly favour inlining, and it was not a hot spot.
- **App UI**: the `Shell` in `garden-app.tsx` (246-844, 600 lines) is large, but it is wiring of descriptions and presses. The render-layer plan (RENDER-06 to RENDER-11) already reshapes it, so a separate refactor would collide.

## Suggested order

1. Candidates 1 and 2, together or one after the other: shared Host semantics, the lowest risk and the most leverage.
2. Candidate 5: perf on the hot path, already fenced by bench tests.
3. Candidate 3, then candidate 4.
4. Candidate 6, the easy `serial` copies first.
5. Candidate 7 whenever the protocol next changes.

## Verification

Read-only review. I made no edits in the repository and ran no tests. Line numbers come from `778123d`. The counts come from `grep` and `wc` (for example, 22 `roster.roster()` calls in compose and 239 `test(` calls in `contract.ts`).
