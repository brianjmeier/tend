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

- [ ] Land, in this order because CS-03 consumes them: `runtime/timers.ts`,
  `runtime/deadline.ts` (with a JS twin for mobile bootstrap),
  `runtime/liveness.ts`, `runtime/serial-worker.ts`,
  `runtime/owned-operation.ts`, `runtime/report.ts`, and
  `disposable-subprocess.ts` extended with the stop ladder; every listed call
  site imports them and the copies are deleted.
- [ ] `packages/decode` (or `protocol/src/decode.ts`), `protocol/src/daemon-identity.ts`
  mirrored in Rust, `protocol/src/stream-envelope.ts`, `protocol/src/errors.ts`,
  `protocol/src/backoff.ts` shared by desktop and mobile; the three port
  re-declarations become type imports.
- [ ] Rust: `issue.rs`, `http_head.rs`, `atomic_file.rs`, one retire ladder in
  `daemon.rs`, generic stream slots in `desktop/mod.rs`; a cross-language
  vector test for `line.rs` ↔ `seal-client.ts` framing.
- [ ] Split the factory-closure files along the audit's extraction map
  (context-hosting, machine-provisioner, session-host, conversation-host,
  relay-core, phone-gateway, `desktop/mod.rs`, `desktop/daemon.rs`), each
  extraction a behavior-preserving commit with the existing tests green.
- [ ] `docs/architecture.md` §2 names the new homes; `check-deps` stays green;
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
