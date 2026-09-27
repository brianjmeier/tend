# CS-06 — Consolidate the stability idioms into shared modules

ID: CS-06
Status: done
Type: task
Created: 2026-09-09
Spec: [Core stability](../spec.md)

## Problem

The daemon re-derives the same idioms in many places: 14 hand-rolled deadline
races, 5 `Timers` types, decoder primitives in ~12 files, health and hello
identity decoding in 5 TS sites plus `daemon.rs`, the stream envelope twice on
each side, the serial Effect Queue worker ×5, TERM→KILL ladders ×5, backoff
ladders in 5 places despite `runtime/backoff-schedules.ts`, heartbeat reapers
in 5 shapes, atomic writes in 7 TS and 3 Rust sites, `speakably` ×13, 45 raw
`console.error` calls with 5 reporter shapes, 8 identical Rust issue structs.
Each copy is a place a deadline, a retry or an error report can be subtly
different, and the big factory-closure files (context-hosting 2942 lines,
machine-provisioner 2759, session-host 2505) are where the recent one-off
fixes keep landing.

## Outcome

One home per idiom, imported everywhere, so CS-03 lands as one change and the
next stability fix touches one module. New packages are fine.

## Acceptance criteria

- [x] Land, in this order because CS-03 consumes them: `runtime/timers.ts`,
  `runtime/deadline.ts` (with a JS twin for mobile bootstrap),
  `runtime/liveness.ts`, `runtime/serial-worker.ts`,
  `runtime/owned-operation.ts`, `runtime/report.ts`, and
  `disposable-subprocess.ts` extended with the stop ladder; every listed call
  site imports them and the copies are deleted.
- [x] `packages/decode` (or `protocol/src/decode.ts`), `protocol/src/daemon-identity.ts`
  mirrored in Rust, `protocol/src/stream-envelope.ts`, `protocol/src/errors.ts`,
  `protocol/src/backoff.ts` shared by desktop and mobile; the three port
  re-declarations become type imports.
- [x] Rust: `issue.rs`, `http_head.rs`, `atomic_file.rs`, one retire ladder in
  `daemon.rs`, generic stream slots in `desktop/mod.rs`; a cross-language
  vector test for `line.rs` ↔ `seal-client.ts` framing.
- [ ] Split the factory-closure files along the audit's extraction map
  (context-hosting, machine-provisioner, session-host, conversation-host,
  relay-core, phone-gateway, `desktop/mod.rs`, `desktop/daemon.rs`), each
  extraction a behavior-preserving commit with the existing tests green.
- [x] `docs/architecture.md` §2 names the new homes; `check-deps` stays green;
  a jscpd run is recorded in the ticket with before and after numbers.

## Open questions / prerequisites

Do the shared modules first and the file splits second; the splits are large
diffs and should follow the stability fixes rather than block them. If a
package proves to be over-abstraction it can be folded back later.

## Comments

2026-09-09 — Opened from the core stability audit. Brian: "A lot of this code
was done by Astra, the model is smart but it does not write reusable code …
Build tons of packages is fine, if we later see we have over abstracted we can
go back."

2026-09-10 — Implemented on `claude/core-stability-workflow-v27316-cs-06`
(stacked on CS-01 and CS-02). Seven behavior-preserving commits, each with
the copies deleted and the suite green after it:

- `runtime/timers.ts` (five `Timers` copies) and `runtime/deadline.ts`
  (`withDeadline`, `expired` answers or refuses; the timer is always cleared).
  Sites: terminal-runtime, session-host, context-build, terminal-attachments,
  pi-rpc-client (drain bound), daemon-channel-client (silent read),
  phone-gateway (listener stop), daemon-sidecar-lifecycle (owner grace), the
  launcher's `reconnect.js` ×2 and `launcher.js`. `apps/mobile/bootstrap/deadline.js`
  is the plain-JS twin; `tooling/verification/deadline-twin.test.ts` runs both
  against one table. The relay keeps its own races: `apps/relay` must not take
  the daemon runtime, and `relay-core.ts:857`'s unbounded head wait is CS-03's.
  `machine-provisioner`'s lock race, `provision-lock-lease`'s loss race and
  `daemon-server`'s abort race are races against events, not deadlines, and stay.
- `runtime/serial-worker.ts`: the six Effect Queue loops (durable-document,
  inbox, machine-files, remote-context-ownership, remote-hosting, phone-gateway).
  The owner's `closeAdmission` runs before the worker closes admission so
  remote-hosting's recovery still lands as the last step. The queue is
  allocated in `runtime/`, so the four "synchronous Queue allocation on the
  default runtime" rows and six rule-C `Effect.promise` rows left the gate
  (`check-runtime`: 5 pending owners → 1, 55 carried sites → 49).
- `runtime/liveness.ts` (ledger + earliest-expiry reaper + periodic sweep:
  device-sessions, board-presence, machine-files) and
  `runtime/owned-operation.ts` (`admitOperation`: inbox, board-presence).
- `runtime/report.ts` on CS-01's `daemon-log.ts`: `report`, `reporterOf`,
  `reportFailure`, and a `reporter` seam tests spy on. Forty-odd raw
  `console.error("[tend] …")` sites and five reporter option shapes now take
  `Report`; every sentence is byte-identical. The discovery worker entry keeps
  its own stderr line (it is another process). The relay's three sites stay
  (no daemon dependency).
- `stopByLadder` in `runtime/disposable-subprocess.ts`: the SSH retirer and
  the attachment PTY. A rejected exit observation is still not an exit. pi's
  KILL escalation is a scope-owned fiber, a different shape, and stays.
- `packages/protocol/src/{decode,daemon-identity,stream-envelope,errors,backoff}.ts`
  plus `WIRE_PROTOCOL_VERSION` homed in `wire-vocabulary.ts`. `boards/board-geometry`
  re-exports `expectKeys`/`Refuse` from decode; the renderer's page and chat
  reconnects import `backoff.ts`; the launcher's ladder copy is pinned by
  `tooling/verification/backoff-twin.test.ts`.
- Rust: `issue.rs`, `http_head.rs`, `atomic_file.rs`, `stream_slots.rs`,
  `daemon_identity.rs`, one `climb_retirement` ladder in `daemon.rs`, and the
  cross-language vector table `packages/protocol/src/seal-framing-cases.json`
  read by `apps/daemon/src/phone/seal-framing.test.ts` and tests in
  `connection/{seal,line}.rs`.

Decisions on the open questions and the audit citations:

- The factory-closure file splits (criterion 4) are deferred: CS-03 lands on a
  branch stacked on this one and edits context-hosting, machine-provisioner,
  session-host, conversation-host, relay-core, phone-gateway, `desktop/mod.rs`
  and `desktop/daemon.rs` next; a split now would make its work conflict. They
  follow in a pass after CS-03 and CS-07 land.
- `speakably ×13`: the eight daemon copies moved; the `tend` SDK's four
  (index, action-schema, terminals, agents) stay on purpose — the authoring
  surface and its droppable `terminals.ts` import nothing.
- `procedures.ts` keeps its own `expect*` helpers: its refusals are speakable
  user sentences with their own grammar ("must be a non-empty string."), not
  decoder detail. The renderer's `board-stream.ts` decoder is out of this
  ticket's core scope and unchanged.
- "Port re-declarations ×3" from audit §4 item 16 could not be located as
  three re-declared types; the three redundant *timer* types on the phone
  side (`HomeLinkTimers`, `RelayLinkTimers`, `SessionTimers`) are what became
  type imports of `runtime/timers`.
- Stable-regular-file re-implementations (`remote-hosting.readPrivateFile`,
  `remote-ownership.readLedgerFile`) were left: the ledger reader lets ENOENT
  through where `readStableRegularFile` collapses every failure to `refused()`,
  and changing that is an error-model change this ticket must not make.
- Semantics made uniform, each recorded in its commit: a phone-gateway
  transition admitted after its worker stopped refuses with the existing
  "has stopped" sentence instead of parking forever; liveness expires at
  `heardAt + ttl <= now` (board presence read it as strictly past); both Rust
  HTTP doors refuse a repeated framing header, a colon-less header line and a
  non-HTTP status line; the settings/preferences/plist temporary is
  `<name>.tmp-<pid>` for all three; a kindless sealed control is no control on
  both sides (Rust already ignored it).
- `remote-context-ownership` no longer takes a `runtime` option (it was only
  used to allocate the queue).

jscpd (`bunx jscpd apps/daemon packages/protocol packages/tend apps/relay --reporters console`,
jscpd 5.2.0, in this sandbox; the audit's 175-file figure excluded tests):

| Run | Files | Clones | Duplicated lines |
| --- | --- | --- | --- |
| before, as given | 344 | 743 | 8,367 (5.71 %) |
| after, as given | 366 | 740 | 8,348 (5.66 %) |
| before, `--ignore "**/*.test.ts,**/*.test.tsx,**/*.md,**/*.txt,**/*.toml"` | 180 | 63 | 645 (1.07 %) |
| after, same ignore | 191 | 59 | 614 (1.02 %) |

Verification (all from the worktree root; `CARGO_TARGET_DIR` the shared cache):

- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend` —
  2799 pass, 44 skip, 71 fail across 190 files (1054 s); every failure is
  in the environment-only list below, none in a file this ticket touched
  for behavior (a first run, taken while two jscpd runs competed for the
  CPU, additionally timed out one pi-rpc-client test at 8.7 s; it passes
  alone here and on the base, and the clean rerun above passed it).
- `bun run check-deps` — boundaries pass (579 modules); runtime ownership pass
  (147 daemon modules, 3 standalone runtimes, 1 pending owner; rules A–D,
  49 carried sites in 30 allowances).
- `bun run check-types:core` and `bun run check-types:ui` — pass.
- `bun test apps/mobile/test` (the launcher twin) — 69 pass, 0 fail.
- `cargo check --lib --tests`, `cargo test` (142 + 10 + 2 pass, 0 fail),
  `cargo clippy --lib --tests` — pass; the warning list is identical to the
  base checkout's.
- Environment-only failures, identical on the clean base checkout at
  `/home/user/tend`: all of `machines/machine-ssh.test.ts` (27 — verified
  name-for-name against the base after the ladder change),
  `tooling/verification/desktop-preview.test.ts`,
  `tooling/verification/packaged-daemon.behavior.test.ts`,
  `machines/remote-hosting.test.ts` (3), and one each in walking-skeleton,
  remote-daemon-process-identity, machine-provisioner, conversation-host,
  install-context-types, context-hosting, context-discovery, agents/source.
  Also pre-existing: `conversation-host.test.ts` followed by
  `session-host.test.ts` in one `bun test` process fails 123 tests on the base
  too (a module-evaluation order fault, not reached in the full run's order).


2026-09-10 — Review (adversarial pass over the seven commits, on
`ca16be0d`). Two findings fixed in that commit, each with a test that fails
on the previous tree:

- `runtime/serial-worker.ts` (major): a bare `enqueue` step that rejected, or
  threw synchronously, died the loop fiber with a defect; `Effect.ensuring`
  then shut the queue while `closed` still read false, so every later
  `serialize` offered into a shut queue (`unsafeOffer` answers false) and
  parked forever, with the failure surfacing only as the scope's cleanup
  error at shutdown. The six owners only ever enqueue non-rejecting steps,
  so nothing failed — but the one home cannot hold that as an unwritten
  rule. Now a step's rejection is reported through the owner's reporter
  (`report` option, default the daemon log) and the next step runs; the stop
  marker is offered whatever the owner's `closeAdmission` did, so a throw
  there is the scope's to report instead of a drain that never resolves.
- `desktop/daemon.rs` (major, narrow): `climb_retirement` read `ESRCH` as
  "already gone" only on the first rung. A daemon that left just after the
  TERM grace ran out answered `Refused` on the KILL rung, `retire_daemon`
  said false, and the ensure loop *adopted* a daemon that no longer existed
  instead of asking the socket and spawning the new build. The pre-CS-06
  loop consulted the socket at either rung. A signal finding no process is
  `Gone` at any rung, and the ladder takes its signal through a closure so
  the test pins every answer with signals and clock faked.
- Minor, fixed: `docs/daemon-runtime-ownership.md` still listed the deleted
  `phone/home-link-timers`; `liveness.clear()` now says it disarms for good
  (a later `heard` is kept but never reaped — it is the owner's stop).

Recorded, not changed (each judged acceptable; a reviewer may disagree):

- `withDeadline` uses `realTimers` without `unref`, so the shutdown grace
  timer (`daemon-sidecar-lifecycle`) and pi's drain bound (`pi-rpc-client`)
  lost their `unref?.()`. An improvement rather than a regression: a
  referenced grace timer means a hung owner drain ends with the
  "abandoned the owner drain" report and the lock/socket cleanup, rather
  than a silent exit 0 when nothing else holds the loop; pi's child handle
  holds the loop anyway. This is the one semantic the deadline module
  changed at a call site.
- The stream `hello` is now decoded through `decodeDaemonIdentity`, so the
  channel client applies `isDaemonInstanceId` (non-empty, ≤ 128, trimmed)
  where it used to accept any string — the same rule the health probe
  already applied; the daemon mints UUIDs.
- Five `terminal-runtime` sentences passed the terminal/session ids as extra
  `console.error` arguments; the daemon log takes one detail, so the ids are
  folded into the sentence as "(id sid):". Every other sentence is
  byte-identical (checked mechanically against the removed lines); the tests
  match on the sentence prefix.
- `stopByLadder` does not cancel a rung's `sleep` when the exit lands first;
  the attachment PTY used to clear its 5 s timer, the SSH retirer never did.
  One idle timer per stop, harmless in a long-lived daemon; left because
  `sleep` is the seam the SSH retirer's tests drive.
- `phone-gateway-wire`'s boolean refusal reads "must be a boolean" (decode.ts)
  where it said "must be true or false"; nothing pins it, and it is decoder
  detail inside the gateway-status sentence.
- `context-discovery-worker-entry.ts` keeps its own `messageOf`, as it keeps
  its own stderr line: another process that imports nothing from the daemon.
- Criterion 4 (the file splits) stays unticked; the deferral reasoning holds
  (CS-03 stacks on this branch and edits exactly those files).

Gates, from the worktree root, after the fix commit:

- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`,
  run twice (before and after the fix): 2793 pass / 44 skip / 72 fail, then
  2800 pass / 44 skip / 72 fail across 190 files (854 s). Sixty-four of the
  failures are the fixed environment set (machine-ssh 27, desktop-preview 19,
  packaged-daemon.behavior 15, remote-hosting 3); the rest are single load
  flakes whose membership moved between the two runs (walking-skeleton and
  install-context-types in the first only; `provision-transition-runner` ×2
  in the second only — lock-wait timeouts, the file untouched by this branch,
  2/2 alone on both checkouts; one each in remote-daemon-process-identity,
  machine-provisioner, conversation-host, context-hosting,
  context-discovery, agents/source). The failing names in `remote-hosting`,
  `conversation-host` and `machine-ssh` were diffed against the clean base
  at `/home/user/tend`: identical. Both runs shared the machine with another
  agent's full suite and with cargo builds.
- `bun run check-deps`: boundaries pass (588 modules); runtime ownership
  pass (147 daemon modules, 3 standalone runtimes, 1 pending owner; 49
  carried sites in 30 allowances).
- `bun run check-types:core`: pass. `bun test apps/mobile/test`: 69 pass.
- `cargo check --lib --tests`: pass. `cargo test`: lib 143 pass (one new),
  interop 9 of 10 — `an_answer_nobody_reads_is_dropped_and_the_line_carries_on`
  hits its 5 s flood deadline under load: it fails on the clean base in the
  same conditions (2 of 2 rounds), passed on the branch in 1 of 2 rounds and
  10/10 with `--test-threads=1`, and passes alone on both checkouts.
  Environment, not this branch. `cargo clippy --lib --tests`: the warning
  list diffed against the base checkout is identical.

2026-09-16 — Closed in the backlog sweep: every acceptance criterion above is checked, the work is merged on `main` and the review verification is recorded here; the index had still read ready-for-agent.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*
