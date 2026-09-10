# CS-06 — Consolidate the stability idioms into shared modules

ID: CS-06
Status: ready-for-agent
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

