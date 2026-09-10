# CS-02 — Make the error model mechanical in Effect and Rust

ID: CS-02
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Core stability](../spec.md)

## Problem

The runtime-ownership gate catches rogue runtimes but not lost errors. The
audit counted ~138 `.catch(() => undefined)` sites of which ~20 discard a
scope's cleanup failure, 25 bare `void` calls with no observer, 41
`Effect.promise` against 6 `Effect.tryPromise`, 69 `stopped` booleans beside
scopes, and in Rust eight `Mutex::lock().unwrap()` on the seal line's hot path
plus 36 `let _ =` on a `Result`. Each is a place a failure can vanish.

## Outcome

Every scope close, fire-and-forget call and foreign boundary reports its
failure to an owner, and a gate refuses new instances of the patterns that
swallow one.

## Acceptance criteria

- [ ] Fix the top instances from the audit's ranked list: the `void serve`
  calls in `phone/relay-link.ts:317` and `phone/sealed-door.ts:154`; the
  swallowed scope closes in `transport/daemon-server.ts:603/607/1249`,
  `phone/phone-gateway.ts:643-645/1243/1319`,
  `conversations/conversation-host.ts:933/1191/1255/1863`,
  `conversations/pi-rpc-client.ts:362/389`; the six `void activation.retire()`
  in `contexts/context-hosting.ts` and `sessions/session-host.ts:1019`; the
  dropped connect failures in `machines/remote-contexts.ts:806/811`; the
  polling loop in `remote-source-publication-relay.ts:109`; the unbounded
  `beforeDrain` in `pi-rpc-client.ts:221-222`.
- [ ] Rust: `connection/line.rs` mutexes recover from poisoning or use
  `parking_lot`; the seal-failure branch at `:194` records a close reason;
  `proxy.rs:64` logs serve errors; `preferences.rs:83` and `mobile.rs:30` stop
  reading a poisoned lock as "no preferences".
- [ ] Extend `tooling/check-runtime-ownership.ts` with rules A–D from the
  audit: no silent close/retire/stop on a `DaemonScope`; a bare `void call()`
  must be owned; `Effect.promise`/`Effect.async` outside `runtime/` ratchet
  through allowances; bootstrap must install both process handlers.
- [ ] Add Cargo `[lints]`: `clippy::unwrap_used = deny`, `expect_used = warn`,
  `let_underscore_must_use = deny`, `let_underscore_future = deny`,
  `unused_must_use = deny`, with per-site allows that carry a reason.
- [ ] `docs/daemon-runtime-ownership.md` gains the error-reporting rule beside
  the ownership rule; the owner checklist lists the new gate.

## Open questions / prerequisites

The ~30 "pre-observe a deferred" idioms and `lstat` existence probes are
acceptable and should be allowlisted by shape, not by file. Rule C's allowance
list should match the pending rows EFF-04/05 already track so the two gates
ratchet together.

## Comments

2026-09-09 — Opened from the core stability audit.
