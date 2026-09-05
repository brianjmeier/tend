# TDD Plan: Direct phone-to-context machine

## Goal

Keep the existing one-machine Mac experience unchanged while routing every
phone request directly through the relay to the machine that owns its context.
Remote contexts automatically gain persistent outbound-only devbox endpoints;
the phone federates all independently available machine sources into one Tend
installation without using the Mac as a runtime proxy.

## Slices

- [✓] 1. Characterize the old A/default boundary — Historical tests pinned explicit home selection before D021 superseded that product rule. [AFK]
- [✓] 2. Keep A reachable and honest — The Mac daemon outlives the app, reconnecting retains stale read-only state, and recovery needs no rescan. [AFK]
- [✓] 3. Prove a hosting daemon can answer directly — A remote sidecar serves its own context through an outbound relay without any listener or Mac hop. [AFK]
- [✓] 4. Fence a departed home — An unchanged legacy A keeps ownership after disconnect; a different secret cannot take its URL. [AFK]
- [✓] 5. Persist the Bun relay fence — The same ownership result survives a real relay stop and restart with fail-closed durable storage. [AFK]
- [✓] 6. Rotate ownership durably — An authenticated owner advances the generation and only the new credential survives lost acknowledgements and restarts. [AFK]
- [✓] 7. Preserve Worker ownership through hibernation — Durable Object reconstruction revalidates attachments against the durable fence. [AFK]
- [✓] 8. Re-characterize the D021 boundary — One Mac source is identical to A; a remote phone projection contains only its owning devbox contexts; no phone request proxies through the Mac. [AFK]
- [✓] 9. Extract one installation-view module — Refactor snapshot federation and target resolution behind a runtime-neutral interface while current Mac behavior stays green. [AFK]
- [✓] 10. Fence machine endpoints inside one installation — Give Mac and every devbox distinct relay credentials, generations, and routes; no shared home secret. [AFK]
- [✓] 11. Centralize the remote daemon plan — Characterize and extract one root/layout/argv plan used by launch and every exact retirement path. [AFK]
- [→] 12. Give every activated devbox a persistent user service — systemd-user ownership survives SSH loss, process death, and reboot-level re-entry. [AFK]
- [ ] 13. Enroll a machine only through authenticated activation — A successful remote activation consumes one scoped installation grant; discovery alone is inert. [AFK]
- [ ] 14. Federate the phone across machine sources — One board merges independent streams and routes reads, mutations, views, and conversations only to their owner. [AFK]
- [ ] 15. Prove partial failure and multiple devboxes — Each offline machine is stale/inert without degrading live peers; ambiguous ownership never mutates. [AFK]
- [ ] 16. Scope device authority and trusted shell delivery — Pair once at the installation, issue audience-scoped machine proofs, and keep one devbox from impersonating peers. [AFK]
- [ ] 17. Validate the release matrix — Run local-only, mixed, multi-devbox, outage, restart, reboot, security, type, and full regression checks. [AFK]

## Active slice

**12. Give every activated devbox a persistent user service**

Acceptance criteria:

- [ ] A successful activation installs and enables one user-owned systemd service using the canonical remote-daemon plan.
- [ ] The devbox daemon survives SSH ControlMaster loss and restarts after process failure without the Mac.
- [ ] Login lingering/reboot behavior is detected explicitly; unsupported persistence fails closed with an actionable machine-unavailable result.
- [ ] Existing activation remains transactional: a failed service install cannot replace or strand a previously healthy daemon.
- [ ] Local Mac contexts and their relay path remain unchanged.

Test files: systemd-user service rendering/install/rollback, SSH-loss survival, restart, and unchanged local compatibility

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

### ✓ 8. Re-characterize the D021 boundary

Tests: daemon desktop/gateway stream separation, Mac projection federation without phone leakage, devbox-owned phone projection, existing local-only phone compatibility, and real relay-only devbox reachability with no Mac process | focused projection 2 passing; board-stream 6 passing; core types green | commits: `051829f9`, `5359fa3e`, `a5506c9d`, `992d6b16`

### ✓ 9. Extract one installation view

Tests: atomic context/session owner resolution, ambiguity refusal, independent machine outage projection, live snapshot-arm isolation, the 45-case remote routing suite, local-to-SSH handoff, and core types | installation view 2 passing; routing reached 45/45 before an unrelated concurrent program-adapter macro edit began blocking whole-file evaluation; focused local reload and core types remain green | commits: `76e04297`, `6d1c5bfe`, `508c40cb`, `6c6faac1`, `6399b55a`

### ✓ 10. Fence machine endpoints inside one installation

Tests: tagged legacy/machine route isolation, exact pre-enrolled tuple authority, peer isolation, API boundary, terminal authentication expiry, scoped rotation, Bun SQLite persistence/restart, Worker KV reconstruction, forged/stale/malformed attachment refusal, production Worker state reconstruction, and unchanged default/fenced Worker A behavior | Bun relay 48 passing (283 assertions); deterministic fence/Worker 27 passing (186 assertions); real Worker A variants 22 passing (105 assertions); core types green; independent review approved | commits: `bbb84997`, `620e3294`, `c2691a44`, `eeeab41c`, `d7dbe727`, `c466ea69`, `b46dbb76`, `4e48671c`, `1e54e9d2`, `d8055a4d`, `55cd8d39`, `c0f0a5bf`, `8aa498f9`, `845a3fe6`, `b763c7c6`, `5889322c`, `48963c69`, `c04ae409`, `b5921055`, `ccaf73a3`, `a8fb3b55`, `509a329a`, `790c8c6e`, `95c57d1a`, `60ea0205`

### ✓ 11. Centralize the remote daemon plan

Tests: exact default/override layout and daemon/login-shell identity, malformed input refusal, public provisioner trace across replacement/launch/health/forwarding, exact failed-start cleanup, behaviorally executed normal and damaged-active retirement with wrong-machine refusal, unchanged CLI socket default, and full existing provision lifecycle | 110 passing, 669 assertions, 6 Linux-only skips; core types green; independent review approved | commit: `978c6d67`

## Notes

- D021 supersedes explicit B selection and the single-active-home transfer. Context placement determines the direct machine endpoint.
- Local-only compatibility is still a release gate: one Mac source must remain observationally current A.
- D015–D018 remain useful fence/rotation infrastructure, but their route key and admission semantics must become machine-scoped before production wiring.
- D018 makes Worker fencing exact, sticky, and fail-closed only behind the explicit gate. The production Worker configuration remains ungated.
- The deterministic reconstruction seam exercises the production restore logic but does not claim a literal runtime-driven hibernation eviction. Isolated local Workers prove the actual storage binding and departed-owner behavior in both default and gated modes.
- `check-types:core` is green. A concurrent unrelated program-adapter macro edit currently blocks runtime evaluation of broad suites that import `program-adapters/source.ts`; focused ownership tests remain available and green.
- Slice 4 introduced only an explicit process-lifetime authority seam. Neither production relay entrypoint uses the memory adapter.
- Do not wire the current single-home rotation into product cutover; D021 deleted that transaction.
- The current unrelated board/pen/Airshapes working-tree changes belong to the user and must remain untouched.
