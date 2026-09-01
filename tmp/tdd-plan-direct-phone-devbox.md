# TDD Plan: Direct phone-to-devbox home

## Goal

Keep Tend Mobile's Mac-owned home as the unchanged default while allowing one
explicitly selected devbox to become a durable, outbound-only phone home that
works when the Mac is asleep or locked. Preserve the same phone URL and enrolled
device across a fenced, recoverable transfer.

## Slices

- [✓] 1. Lock A as the default — Remote contexts alone never create or select a remote phone home. [AFK]
- [✓] 2. Keep A reachable and honest — The Mac daemon outlives the app, reconnecting retains stale read-only state, and recovery needs no rescan. [AFK]
- [✓] 3. Add an inert direct-devbox capability — An explicitly selected remote sidecar can answer the existing gateway over an outbound relay without any listener. [AFK]
- [✓] 4. Fence a departed home — An unchanged legacy A keeps ownership after disconnect; a different secret cannot take its URL. [AFK]
- [✓] 5. Persist the Bun relay fence — The same ownership result survives a real relay stop and restart with fail-closed durable storage. [AFK]
- [✓] 6. Rotate ownership durably — An authenticated owner advances the generation and only the new credential survives lost acknowledgements and restarts. [AFK]
- [✓] 7. Preserve Worker ownership through hibernation — Durable Object reconstruction revalidates attachments against the durable fence. [AFK]
- [→] 8. Gate hosted legacy enrollment — Choose and prove bounded admission plus an explicit recovery path before shared-relay enforcement. [HITL]
- [ ] 9. Centralize the remote daemon plan — Characterize and extract one root/layout/argv plan used by launch and every exact retirement path. [AFK]
- [ ] 10. Give the selected devbox a persistent user service — Explicit systemd-user ownership survives SSH loss, process death, and reboot-level re-entry; default remotes remain `/tmp` plus `nohup`. [AFK]
- [ ] 11. Stage transfer without moving authority — Copy the existing identity/device state and prove B ready while A remains the sole relay owner. [AFK]
- [ ] 12. Commit or roll back the fenced transfer — Rotate, activate, verify, and recover after every phase with exactly one owner and no phone rescan. [AFK]
- [ ] 13. Expose explicit selection safely — Settings show durable intent versus applied owner; no selection preserves A byte-for-byte. [AFK]
- [ ] 14. Validate the release matrix — Run local-only, direct-devbox, outage, restart, reboot, security, type, and full regression checks. [AFK]

## Active slice

**8. Gate hosted legacy enrollment**

Acceptance criteria:

- [ ] Existing A users are not silently enrolled into shared durable ownership, and no remote-context discovery can opt them into B.
- [ ] The admission path is bounded: an attacker cannot anonymously claim an unoccupied historical home on the shared relay.
- [ ] A connected legacy owner can enroll without a phone rescan or mandatory account login.
- [ ] An offline owner has an explicit recovery path whose security and product tradeoff is documented before implementation.
- [ ] The hosted gate stays disabled until admission and recovery behavior have executable coverage.

Test files: focused hosted-admission contract tests plus Worker integration coverage

## Completed

### ✓ 1. Lock A as the default

Tests: `src/phone-home-placement.test.ts`, `src/phone-home-sidecar.test.ts` | commits: `038becd2`, `b2796411`

### ✓ 2. Keep A reachable and honest

Tests: phone application, gateway, launcher lifecycle, and reconnect suites | commits: `30690c24`, `90cd3f2f`, `2aa6ee19`, `8cb34645`, `8ea556c7`, `593d8964`

### ✓ 3. Add an inert direct-devbox capability

Tests: placement, machine identity, daemon sidecar, real relay-only process, phone wire, and desktop-only deployment suites | 69 focused tests green | commits: `83f5fb64`, `92dd1d3e`, `fffe5a1d`

### ✓ 4. Fence a departed home

Tests: `relay/relay.test.ts`, `relay/relay-suite.ts`, A-path sidecar/home-link/wire suites, and Worker protocol parity | Bun relay 23 passing; A path 12 passing; Worker parity 10 passing, 2 intentionally deferred | commit: `e11e3238`

### ✓ 5. Persist the Bun relay fence

Tests: real Bun relay/SQLite restart, two-connection claim race, corrupt and noncanonical registry refusal, primary-key index integrity, A-path compatibility | Bun relay 28 passing; A path 13 passing | commit: `658d9e57`

### ✓ 6. Rotate ownership durably

Tests: exact generation-less A wire, transition-start route teardown, malformed and stale targets, SQLite restart and exact-successor replay, `0→1→2`, lost receipt, delayed authentication, concurrent different successors, Bun/Worker protocol parity | Bun relay 41 passing (239 assertions); A path 13 passing (79 assertions); Worker parity 10 passing, 2 intentionally deferred | commit: `a7c3abd8`

### ✓ 7. Preserve Worker ownership through reconstruction

Tests: Durable Object storage adapter, sticky gated mode, strict attachment reconstruction, stale/superseded closure, exact-successor rotation, duplicate restore arbitration, serialization failure, corrupt authority, and isolated real-Worker default/gated persistence | deterministic Worker fence suite 17 passing (130 assertions); default real Worker 11 passing, 2 intentionally deferred (52 assertions); gated real Worker 11 passing, 2 intentionally deferred (53 assertions); A compatibility 10 passing (66 assertions) | commits: `cb7df1dc`, `65230a8a`, `8e4a05b5`, `d4f74278`, `3e2a884e`, `97742558`, `14cbf4c0`, `7dac2671`

## Notes

- D006 is the release gate: A is the default; B is explicit opt-in only.
- D015 preserves A's legacy wire with generation-zero enrollment. It does not authorize shared hosted rollout without the slice 8 admission/recovery decision.
- D018 makes Worker fencing exact, sticky, and fail-closed only behind the explicit gate. The production Worker configuration remains ungated.
- The deterministic reconstruction seam exercises the production restore logic but does not claim a literal runtime-driven hibernation eviction. Isolated local Workers prove the actual storage binding and departed-owner behavior in both default and gated modes.
- `check-types:core` was green after the Worker changes. It is currently blocked only by two implicit-`any` parameters in the user's concurrent, unrelated `src/program-adapters/pi-extension.test.ts` edit; slice 7 files report no type errors.
- Slice 4 introduced only an explicit process-lifetime authority seam. Neither production relay entrypoint uses the memory adapter.
- Complete D010 (slices 4–8) before persistent B ownership or any product cutover wiring.
- The current unrelated board/pen/Airshapes working-tree changes belong to the user and must remain untouched.
