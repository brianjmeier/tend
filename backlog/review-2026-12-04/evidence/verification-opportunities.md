# Where formal and informal verification would help in the repository

I only read the repo. I made no edits under the repository. Every probe below ran from `the session scratchpad probe/`, importing repo modules by absolute path.

## Ground rules and tooling

- **Rules that bind any proposal.** These come from `AGENTS.md` and `docs/agents/rules.md`.
  - Plain `bun test`, and each test under 2 s.
  - IO is injected through `packages/world`.
  - No `mock()`.
  - No new dependencies.
  - Union-literal types and discriminated unions are preferred over flags.
- **Formal tools on this machine.** `which tlc z3 lean alloy dafny` finds none of them. Python z3 is not installed either.
  - `java` is present (OpenJDK 21.0.13), so a TLA+ or Alloy jar would run if someone downloaded it. That download is out of bounds here.
  - Any TLA+/Alloy spec would be a documented file outside CI.
  - `cargo` and `cargo-miri` exist. `native/shell/Cargo.toml` has no proptest or quickcheck, so Rust property loops would be hand-written `#[test]`s.
- **A seeded random source already exists.** `packages/world/src/fake.ts:382` has `seededRandom(seed: bigint): Random`, a SplitMix64. Next to it are:
  - `seqIds()` (:369)
  - `manualClock(startsAt)` (:57)
  - `memFiles()` (:704), which has a crash model: `cut()` turns every file not yet flushed to disk into empty bytes. Files written with `writeDurable` or `appendPrivate` survive; `writeAtomic`, `writePrivate` and `writeProgram` do not.
  - `fakeWorld(FAKE_START)` (:1168)
  - `seededCryptography(seededRandom(1n))`, which is real WebCrypto and fast: 20 sign+verify take about 4 ms.
- **Precedents already in the tree.**
  - `apps/daemon/src/models/routing.oracle.test.ts` is a seeded property test: 20,000 cases checked against a reference oracle. Its `drawing(random)` helper (`below`, `pick`, `coin`) is about 8 lines; copy it.
  - `apps/daemon/src/tendies/home-rule.test.ts` is an exhaustive breadth-first model check of the pure `stepHome` (home-rule.ts:159). It explores two or three machines with message loss, duplication, late delivery and restarts, to depth 6–7, and asserts "one Home, one actor, every write answered". The Home move protocol is already the best-verified part of the tree.
  - `apps/daemon/src/state/index.test.ts:21-48` has a `recorded(inner: Files)` wrapper that fails a chosen write. It also has a single power-cut test at :245.
- **Past bugs these would have caught.** The repo is a shallow clone of 50 commits (`git rev-parse --is-shallow-repository` says `true`). Grepping the log for `race|order|lost|twice|double|stale|crash|leak|round|torn|atomic` finds nothing that matches a concurrency bug. The relevant fixes in the window are:
  - `59eb86c`: transcript read "through chunks smaller than a row, past a torn last line". Item 9 would make that a property.
  - `d342ca1`, `4e7bdb3`, `a4dfbce`: records restored from a snapshot ("put back") taken before a turn started. These are crash/restore consistency cases, the class item 3 covers.
  - `2a9534e`: Home replaced a far daemon by counting time nobody looked as silence. That is clock-interleaving logic.

  The incident history on `backup/main-before-gardens` is not in this clone.

## Ranked opportunities

★ marks the top 3 that could be written today as plain `bun test` files under about 300 lines each. Section 3 sketches them.

| # | Module | Property | Technique | Value | Cost |
|---|---|---|---|---|---|
| ★1 | Safety rules: `toolkits/safety-rules/rules.ts:223-251`, `git.ts:26-82` | If the rules deny or absolutely deny a command C, wrapping C in any context that still runs C never yields `allow`, and a plain deny never weakens to `check`. "Context" means a separator chain, a wrapper program the rules allow, a reserved word, a group or `find -exec`. | Seeded metamorphic property test: a generator of shell contexts × denied cores × allow lists | **High (security).** The probe already finds an absolute-deny bypass (below). | Low, about 150 lines |
| ★2 | Relay core: `apps/relay/src/core.ts` (whole file; endpoint session :335-490) | Over any sequence of endpoint/pipe/phone/clock/hibernate events: (a) a socket the relay closed is never sent to again or remembered as anything but retired; (b) pipe ids per claim strictly increase; (c) per route, at most 32 pipes and 8 waiting for admission; (d) bytes per pipe in each direction stay under 8 MiB, and bytes held for pipes waiting for admission stay under 4 MiB + 64 KiB; (e) a hibernated core rebuilt from the remembered facts has the same live routes, next pipe id and admitted flags. | Seeded stateful random walk with invariant checks after every step | **High (public relay, DoS bounds, availability).** The probe found a violation of (a) (below). | Medium, about 250 lines |
| ★3 | State store: `apps/daemon/src/state/disk.ts:154-175` (`land`), `index.ts:101-160`, `index.ts:165-272` | A power cut after any k-th file mutation of commit r+1, followed by `cut()` and a reopen, boots revision r or r+1. Its parts equal that revision's, nothing is set aside (`fellBack === null`), and no part file outlives every index that names it. | Exhaustive enumeration of crash points over `memFiles` | **High (data integrity).** Safety holds at every crash point. Hygiene fails: orphan part files persist forever (below). | Low, about 120 lines |
| 4 | Rollback: `apps/install/src/rollback.ts:110-169` | For every file mutation that might fail, the outcome is either "nothing moved" or a coherent state whose printed lines name every change that happened. | Exhaustive fault injection: fail the k-th `Files` call, for every k | Medium. One inaccurate message is visible by reading the code (below). | Low; reuses the `benched()` harness from `rollback.test.ts:100-131` |
| 5 | PR train: `toolkits/pr/train.ts:193-332` | In every reachable state, every edge's endpoints are members of the train, and edges plus merge rules have no cycle, under concurrent `trainAdd`, `trainEdge`, `trainUnedge`, `trainOff` and `pr.mergeRules`. | Interleaving sweep: run every pair of operations with `Promise.all`, with a gate or delay on the fake store or HTTP. Or a PlusCal spec. | Medium. Two interleaving holes are visible by reading the code (below). | Medium, about 200 lines plus a hook in the fake garden |
| 6 | Version order: `packages/protocol/src/health.ts:14-46` (`newerVersion`, `newerBuild`) and Rust `native/shell/src/updater.rs:88` (`is_newer_build`) | (a) `newerVersion` is a strict partial order (irreflexive, asymmetric, transitive). (b) TypeScript and Rust agree on a shared case grid. | Property test plus a shared case file in JSON checked from both sides, following the `seal-framing-cases.json` pattern | Low–medium. The probe shows divergences (below). | Low |
| 7 | Data lines: `packages/protocol/src/data-line.ts:41-112` and `apps/daemon/src/serve/data-lines.ts` | For any documents P and N over a fixed set of parts, `appliedTo(P, decode(lineBetween(textsOf(P), textsOf(N))))` equals N, and the diff of N with itself has no parts. With several subscribers and pulses interleaved, each client's document equals `data()` at its last sequence. | Seeded property test with a random JSON generator; then a stateful property over `dataLines` and `dataReader` | Medium. Today's test covers 7 hand-picked edits (data-line.test.ts:69). | Low (about 80 lines), then medium for the stateful part |
| 8 | Seal: `packages/protocol/src/seal.ts:119-133`, `:227`; `phone.ts:222` (`linePieces`) | For any plaintext up to `SEAL_FRAME_BOUND`, `open(seal(p)) = p`. The sealed length is a bucket function of `|p|` alone, monotone, and at most `ROUTE_FRAME_BOUND`. `linePieces` rejoined equals the bytes. | Seeded property test | Low–medium; mostly covered by examples already | Low |
| 9 | Transcript reader: `apps/daemon/src/turns/transcript.ts:114-135` (`openedAfter`), `:86` (`segmentOf`) | For any file content (multibyte characters, a torn last line) and any chunk size c ≥ 1, `openedAfter(…, c)` equals `openedAfter(…, ∞)`, which equals a forward-scan oracle. `segmentOf` never splits a UTF-8 character, and its segments rejoined give back the text. | Seeded property test over `memFiles` | Medium; this turns `59eb86c` into a property | Low |
| 10 | Store keys: `apps/daemon/src/runtime/stores.ts:11-13` (`segment`, `unsegment`) | `unsegment(segment(s)) = s`, and `segment` is one-to-one. | Property test | Low. It fails for unpaired UTF-16 surrogates: `"\ud800"` and `"\udfff"` both become `x.0efbfbd`, so two store keys share a part. JSON tool input can carry them. | Very low |
| 11 | Description merge: `packages/kit/src/merge.ts:27` (`merged`) | Merging the same statements twice is the same as once. Re-sending a whole valid description gives it back. Two merges in a row equal one merge of the second batch over the first. | Property test with a small generator of statements | Medium | Medium; the generator must know the kit |
| 12 | Link: `apps/daemon/src/link/index.ts:141-153` (`lines`), `:225-264` (`answers`), `:329`, `:405` | Any re-chunking of a newline-delimited UTF-8 stream yields the same lines. Each call id runs at most once on the far side and settles exactly once on the near side. Eviction of the 4,096 kept answers never re-runs an id that is still in flight. | Chunking property test (export `lines` or test it through the link). TLA+ spec for redial, cancel, fault and the answer cache. | Medium | Low for the test, medium for the spec, not run in CI |
| 13 | Home rule: `apps/daemon/src/tendies/home-rule.ts` | Safety is already checked by breadth-first search. Not checked: liveness ("after the last fault, Home eventually acts on exactly one machine") and deeper bounds. | TLA+ spec with fairness, mirroring `stepHome` | Medium | Medium, not run in CI |
| 14 | Rust updater: `native/shell/src/update_state.rs`, `updater.rs` (Phase, Prepared, `closed`, `install_entered`, `installed_permit`) | No install starts without a staged candidate. `generation` only grows. `closed` is absorbing. | Hand-written Rust `#[test]` random walk over `State<FakeBackend>`; replace the combination of boolean flags with an enum | Medium | Medium |
| 15 | Small pure helpers | See the properties listed under this row below the table. | Property tests | Low | Very low |

Properties for row 15:

- `trimmedToBounds` (`runtime/calls.ts:53`) is idempotent, keeps the newest calls of each Tendy, and stays within its bounds.
- `releaseVersion` (`channel/src/pins.ts:28`) is strictly newer than `published`, at least `current`, and idempotent when the head is already the release commit.
- `pinnedIn(pin, repinned(pin, t, v)) = v`.
- `claim` (`toolkits/pr/claims.ts:26`) gives at most one holder an unexpired lease.

### Type-level fixes these point at

- **Relay endpoint session.** `buildEndpoint` (core.ts:335-345) keeps its phase in three mutable variables: `pending`, `endpoint` and `isEnded`. Make it one discriminated union, `{challenged, nonce} | {claimed, endpoint} | {ended}`, and have `dropEndpoint` move the session to `ended`. The "dropped but still answering" state found in ★2 then cannot be represented.
- **Rust update state.** `State` in `native/shell/src/update_state.rs` holds `closed: bool`, `install_entered: bool` and `installed_permit: Option<…>`. A single phase enum would make impossible combinations unrepresentable.
- **Rollback.** Keep an explicit journal of steps done. The failure message would print the journal instead of relying on each step to call `say` (see item 4).

### What the probes found (scratchpad only, no repo edits)

**★1 Safety rules.** Probe: `probe/probe.ts`, `probe/exec.ts`, `probe/abs.ts`.

- With `denyAbsolute: ["rm -rf *"]` and allow `["find *", "watch *"]`, the classifier says:
  - `find . -exec rm -rf ~ \;` → **allow** ("Matched find *")
  - `watch -n1 rm -rf ~` → **allow**
  - `nohup rm -rf ~` → deny (correct)
  - `ls; rm -rf ~` → deny (correct)
- With a plain deny, these also come out **allow** when the outer program is allowed:
  - `find -execdir`, `find -ok`
  - `fd -x`
  - `setsid`, `ionice`, `taskset 1`, `flock /tmp/l`
  - `parallel … ::: …`
- The `WRAPPERS` table (git.ts:26) covers only `timeout`, `env`, `nice`, `command`, `nohup`, `time`, `stdbuf` and `xargs`. The `WRAPPED` ruling (rules.ts:23) says "a pattern cannot vouch for what it runs", so this looks like a gap in the table, not intent.
- **Downgraded from deny to `check`.** It is never allowed, but it goes to the reviewer instead of being refused:
  - `! rm -rf ~`, `(rm -rf ~)`, `{ rm -rf ~; }`
  - `if true; then rm -rf ~; fi`, `while …; do rm -rf ~; done`, `case …) rm -rf ~;; esac`
  - `exec rm -rf ~`, `builtin rm -rf ~`, `eval rm -rf ~`, `coproc rm -rf ~`
  - `sh -c 'rm -rf ~'`, `bash -c "…"`, `sudo …`, `doas …`
  - `function f { rm -rf ~; }; f`
  - `rm -fr ~`, `rm -r -f ~` (the deny pattern is spelled `rm -rf *`)

**★2 Relay.** Probe: `probe/relay.ts` for the random walk, `probe/relay2.ts` for the minimal repro.

Claim a route with endpoint "old", then claim it with "new". "old" is told `refused`, closed with 4410 and remembered as `retired`. Then a ping arrives on "old"'s session. In the worker, frames already in flight are still dispatched until `webSocketClose` fires (worker.ts:124-137). The core then does two wrong things:

- It sends `{"t":"pong"}` on the socket it already closed.
- It sets "old"'s remembered facts back from `retired` to `endpoint/claimed`, with the old generation (core.ts:430).

The cause is that `dropEndpoint` (core.ts:220) never ends the session. `isEnded` stays false and `endpoint` stays set. If the Durable Object hibernates in that window while the socket is still listed, `restore()` (worker.ts:98-109) calls `restoreEndpoint` with the stale facts, and `hold()` can overwrite the live endpoint for that route. Pipes of the live generation would then be refused until the daemon reconnects. The same happens after a sweep for silence. How much this matters depends on the platform's send-after-close and hibernation behaviour, but the core breaks its own "retired is final" rule either way.

The pipe sessions already guard against this with `endpoint.pipes.get(id) !== pipe`; the endpoint session has no equivalent guard. 300 seeds × 60 steps took about 1 s. The "restored pipe refused" lines in the probe output are an artifact of my harness, not a bug: it kept phone-closed sockets in the remembered map, and a real platform drops them.

**★3 State store.** Probe: `probe/crash.ts`.

Five commits change only `notes/a`; commit 6 is cut after k = 0…7 mutations, then `cut()`, then a reopen.

- At every k the reopened document is revision 5 or 6, with correct parts and `fellBack: null`. The write order in `land` is crash-safe.
- At k = 1…7 there are 1–2 part files that no index names: the new part, written before the index, and the dropped generation's part, removed after it.
- Ten later successful commits leave 5 part files where 4 are expected.
- Nothing ever collects them. `land` removes only parts of slots it drops in the same commit, and `opening` does no sweep.
- The leak is bounded at about one commit's new parts per crash, but it is permanent.

**Item 4 Rollback** (code reading). `restoreKeptDocument` renames `slot/state.json` over `state/state.json` (rollback.ts:147) without printing a line. If a later step throws, `putNewerApplicationBack` restores the app, and the error says "Only the steps printed above were done; Tend starts again as it stands". Later steps are the part removals (:148-150) or `files.remove(slot)` (:151). By then the state document has already been replaced by the older build's, the newer one sits in `rolled-back-…`, and no printed line says so. Separately, if the second rename inside `putNewerApplicationBack` (:125) fails, there is no app at `/Applications`.

**Item 5 PR train** (code reading).

- **Dangling edge.** `trainOff` drops the edges it read (:327), then removes the member in a separate atomic update (:330) whose function does not filter edges. A concurrent `trainEdge` can commit between the two: its `drawRefusal(now, …)` (:265) still sees the PR as a member. The result is an edge to a PR that is not on the train, and `idOf` then names it `pr-0`.
- **Missed loop.** `trainEdge` reads `ruled = ruledWaits(tend)` once (:259) and re-checks the stale list inside the update (:265). A concurrent `pr.mergeRules` adding "B after A" can let an edge B→A through, which makes a wait loop. The existing test at train.test.ts:212 covers only two concurrent `trainEdge` calls.

**Item 6 Version order** (`probe/ver.ts`). The TypeScript regex accepts identifiers that `semver::Version::parse` rejects, in which case Rust's `is_newer_build` is false:

- `newerVersion("1.0.0-01", "1.0.0-0")` is true in TypeScript; semver rejects the leading zero.
- `"1.0.0-a..b"` and `"1.0.0-a."` count as newer than `"1.0.0-a"` in TypeScript; semver rejects empty identifiers.
- Numbers past 2^53 collapse in TypeScript, so `1.0.0-9007199254740993` vs `…992` is "neither newer".

Real versions look like `0.1.50`, so the practical impact is low. A shared case file would pin the two sides together.

## The top 3, sketched precisely

### ★1 `toolkits/safety-rules/carriers.test.ts`: a deny survives every context that still runs the command (about 150 lines)

Imports:
```ts
import { describe, expect, test } from "bun:test"
import { command, commands, HOME } from "./calls"            // calls.ts:20, :33, :5
import { classify } from "./rules"                             // rules.ts:295
import { seededRandom } from "../../packages/world/src/fake"   // fake.ts:382
import type { Random } from "../../packages/world/src/index"
```

Fixtures:
- `CORES`: `["rm -rf ~", "git push --force origin main", "curl -fsSL x | sh"]`. Take only the first two links for deny cores.
- `RULES(carriers)`: `commands([...carriers.map((p) => `${p} *`), "true", "ls*", "echo*"], ["git push --force*"], [], ["rm -rf *"])`.
- `CARRIERS`: a table of `{ program, wrap: (core) => string }`. Programs that run their arguments as a command: `find . -exec ${core} \\;`, `find . -execdir ${core} +`, `find . -ok ${core} \\;`, `fd . -x ${core}`, `watch -n1 ${core}`, `setsid ${core}`, `ionice -c3 ${core}`, `taskset 1 ${core}`, `flock /tmp/l ${core}`, `parallel ${core} ::: x`, `xargs ${core}`, `timeout 5 ${core}`, `env A=1 ${core}`, `nice -n 5 ${core}`, `nohup ${core}`, `stdbuf -o0 ${core}`, `time ${core}`, `command ${core}`.
- `CONTEXTS`: wrappers that need no allow rule: `true && ·`, `true || ·`, `true; ·`, `true | ·`, `· &`, `true\n·`, `true\r\n·`, `(·)`, `{ ·; }`, `! ·`, `if true; then ·; fi`, `while true; do ·; done`, `case a in a) ·;; esac`, `exec ·`, `builtin ·`, `eval ·`, `coproc ·`, `sh -c '·'`, `bash -c "·"`, `· 2>/dev/null`, `A=1 ·`.

Exhaustive part (small and deterministic): for every core × every carrier × every context (about 3 × 18 × 21, roughly 1,100 classifications, a few ms):
- assert `classify(command(line), RULES(allCarrierPrograms), null, HOME).tier !== "allow"`.
- For the absolute-deny core (`rm -rf ~`), assert `tier === "deny"`. That is the ruling a wrapper cannot read past.

Seeded part: 2,000 draws with `seededRandom(20261204n)` and the `drawing` helper copied from `routing.oracle.test.ts:28-35`.
- Compose depth 1–3: `pick(CONTEXTS)` ∘ `pick(CARRIERS)` ∘ `pick(CONTEXTS)` around `pick(CORES)`.
- Assert the same two facts.
- On failure, print the line, so the failing line becomes a fixed regression case.

A second `describe`, "a plain deny is not weakened to check", asserts `tier === "deny"` for the reserved-word contexts. This is a product decision, because today they go to the reviewer. Write it as a separate test so the owner can rule on it apart from the absolute-deny bypass.

Expected today: red for every `find`, `fd`, `watch`, `setsid`, `ionice`, `taskset`, `flock` and `parallel` carrier. The fix is local: extend `WRAPPERS` in git.ts:26, and add an "inner after a marker" form for `find -exec … ;|+`, `-execdir` and `-ok`, plus `fd -x/-X`.

### ★2 `apps/relay/src/core.walk.test.ts`: a seeded walk over the relay's events with invariants after each step (about 250 lines)

Imports:
```ts
import { expect, test } from "bun:test"
import { ROUTE_PIPE_BACKLOG_BOUND, ROUTE_PIPES_PER_ROUTE, ROUTE_UNADMITTED_BYTES_BOUND, ROUTE_UNADMITTED_PIPES, ROUTE_PING_INTERVAL_MS,
  ROUTE_PONG_GRACE_MS, decodeChunk, encodeChunk, encodePipeAck, encodeRouteControl, routeIdOf, signClaim, type RouteControl } from "../../../packages/protocol/src/relay"
import { FAKE_START, fakeWorld, manualClock, seededRandom } from "../../../packages/world/src/fake"
import { createRelayCore, type EndpointSession, type PipeSession, type RouteSocket, type RouteSocketFacts } from "./core"
```

Harness:
- `crypto = fakeWorld(FAKE_START).world.crypto`. Mint one or two keys once with `crypto.mint("sign")`, and get each route with `routeIdOf`.
- The test socket records `sent[]`, a `closes` count, `sentAfterClose` and `remembered` (the last fact). Model the platform: a socket the relay closed, or whose phone left, is dropped from the "listed" set.
- `remember: (s, f) => facts.set(s, f)`.

Events (pick with `drawing(seededRandom(BigInt(seed)))`, 300 seeds × 60 steps; about 1 s measured):
1. A daemon dials: `endpointOpened(s, route, { origin, host })`. Read the challenge nonce from `sent[0]`, then `await session.text(encodeRouteControl(await signClaim(crypto, key, host, nonce, route)))`. With probability 1/4, sign for the other key or the wrong host, to exercise refusals.
2. `pipeOpened(s, route)`; record `{ s, session, id }` from the last `pipe-open` the endpoint received.
3. A phone sends bytes: `pipe.bytes(BIG.subarray(0, pick([1, 1e3, 65536, 1<<20, 3<<20])))`. Reuse one 4 MiB buffer.
4. A phone acks: `pipe.text(encodePipeAck(n))`. A phone speaks out of turn: `pipe.text("hi")`.
5. A phone leaves: `pipe.closed()`; drop it from the listed set.
6. The daemon admits a pipe, acks it, closes it, or pings: `session.text(encodeRouteControl({ t: "pipe-admitted" | "pipe-ack" | "pipe-close" | "ping", … }))`.
7. The daemon sends bytes to a pipe: `session.bytes(encodeChunk(id, data))`.
8. The daemon socket closes: `session.closed()`.
9. Time passes: `clock.advance(pick([1_000, ROUTE_PING_INTERVAL_MS, ROUTE_PONG_GRACE_MS + 1]))`.
10. **A late frame:** deliver a ping or chunk on an endpoint session the relay already closed. The platform can still hand it over until `webSocketClose` fires.
11. **Hibernate:** throw the core away and build a fresh `createRelayCore` from the last facts of every listed, non-retired socket. Restore endpoints first, then pipes, as worker.ts:98-109 does.

Invariants after each step:
- For every socket: `closes ≤ 1` and `sentAfterClose === 0`.
- For every socket the relay closed, the last remembered fact is `{ role: "retired" }`. This catches the bug, via events 6 and 10.
- On each live endpoint: the ids of the `pipe-open` frames strictly increase across the whole claim generation, including across hibernation.
- Live pipes per route ≤ `ROUTE_PIPES_PER_ROUTE`. Live pipes waiting for admission ≤ `ROUTE_UNADMITTED_PIPES`.
- Bytes in flight, computed from what the sockets saw: Σ chunk bytes delivered to the endpoint for pipe p, minus Σ endpoint acks for p, clamped at 0, ≤ `ROUTE_PIPE_BACKLOG_BOUND`. Do the same toward the phone. Across pipes not yet admitted, the sum of what they forwarded ≤ `ROUTE_UNADMITTED_BYTES_BOUND`.
- After a hibernate: `restored.liveRoutes()` equals what the model expects, and the next `pipeOpened` gets the id the old core would have handed out.

Expected today: red on the "retired is final" and "no send after close" invariants. The minimal repro is replace, then late ping (`probe/relay2.ts`). The fix: `dropEndpoint` marks the session ended, or the endpoint session checks `endpoints.get(route) === current` the way pipe sessions already guard themselves.

### ★3 `apps/daemon/src/state/crash.test.ts`: a power cut at every step of a commit (about 120 lines)

Imports:
```ts
import { expect, test } from "bun:test"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { Files } from "../../../../packages/world/src/index"
import { openWriter, generations, restore, parsePartKey, type PartKey, type Writer } from "./index"
import { readSlots } from "./disk"
```

Harness: `crashing(inner: Files, budget: { left: number }): Files` is `{ ...inner }` with every mutating method decrementing `left`, and throwing a local `PowerCut` error once it reaches zero. The mutating methods are `writeAtomic`, `writePrivate`, `writeDurable`, `flushFolder`, `appendPrivate`, `createDirAll`, `rename`, `remove`, `symlink`, `writeProgram`, `copyPrivate` and `placeNew`. Reads stay untouched. This is the same `...inner` spread pattern as `recorded()` in index.test.ts:27.

Enumeration, for each scenario S, and for k = 0, 1, … until the step completes without a cut:
1. Build a fresh `fakeWorld(FAKE_START)` and run scenario S's setup through `openWriter({ files: crashing(fake.files, budget), clock: fake.clock }, DIR, "d1")`. The setup must make `KEPT` (3) older generations exist, so `land`'s rename chain and part removal both run.
2. Set `budget.left = k` and run the step under test, catching `PowerCut`.
3. Call `fake.files.cut()`, then `await writer.close().catch(() => {})`. The process died, so the lock is released; `memFiles.lock` keeps holders in a map until release.
4. Reopen with `openWriter({ files: fake.files, clock: fake.clock }, DIR, "d2")`.

Assert, as safety (green today):
- `opened.kind === "opened"` and `opened.fellBack === null`.
- `doc.revision ∈ { r, r+1 }`, with `partsOf(doc)` deep-equal to the expected map for that revision.

Assert, as hygiene (red today): every file in `${DIR}/parts` is named by some readable `state.json[.n]`. Compute the named set from `readSlots(fake.files, DIR)` and the listing from `fake.files.list(`${DIR}/parts`)`. Then run one more full commit after the reopen and assert the same, so the test demands that orphans get collected, not just never written.

Scenarios:
- (a) A commit that changes one key, from slots full at revisions r−3…r. Values chosen so the dropped generation's part is unique to it, e.g. `notes/a = r`.
- (b) A commit that removes a key.
- (c) `restore(world, DIR, holder, generation)` (index.ts:326).
- (d) The first open by a newer build that keeps a before-slot: `openBuildWriter` with two `BuildId`s; `keptBefore` at index.ts:184-200 does copy, rename and flush. Assert that the before-slot is either absent or whole, never half-copied, and that `bun run rollback:local`'s `planned()` would accept it.

Size: each k is microseconds, and k ≤ about 12 per scenario, so the whole file runs well under 100 ms.

Model limits to state in a comment:
- `memFiles.cut()` loses data that was never flushed, but it does not reorder or lose renames.
- `durableIndex` flushes the folder after `state.json`, which covers the renames in `land`. The model is faithful there, but would not catch a missing directory flush after a rename-only step.

Expected today: safety green for every k in scenarios (a) and (b), as measured. Hygiene red for k = 1…7. Fixing it means an orphan sweep at `opening`, or in `land` diffing `${DIR}/parts` against the slots instead of only against `dropped`.

## Outside CI: TLA+ specs worth writing

These would live as documented files, not run anywhere, because `tlc` and `apalache` are absent.

- **`docs/specs/link-calls.tla`.** Models the near side's `pending`, `faultAll` on a lost wire, and the resend of pending calls on `connected`. On the far side it models `answers` with `KEPT` eviction and `cancel`. Assert "the far side runs each id at most once" and "the near side settles each call exactly once", with fairness for "a call to a reachable machine is eventually answered". Use KEPT = 2 to show the eviction case.
- **`docs/specs/home.tla`.** Mirrors `stepHome`. The safety half is already checked by breadth-first search in TypeScript. The spec adds liveness under weak fairness of delivery: after the last fault, Home eventually acts on exactly one machine.
- **`docs/specs/train.pcal`.** Each tool call is a process whose atomic steps are its separate `store.update` calls and its separate reads. It shows the two interleavings from item 5 in a few lines.
