# Core stability: launch-grade daemon and connection

Brian's direction, 2026-09-09: Tend core must be stable, clean, well
architected and documented so it can ship and launch as soon as possible. Use
Effect and Rust to their advantage so no error goes unhandled; consolidate
duplicated idioms because DRY code is easier to stabilize; more packages are
acceptable and over-abstraction can be walked back later.

Scope is core only: `apps/daemon`, `native/tend-shell`, `packages/protocol`,
`packages/tend`, `apps/relay`. Authored contexts, extensions and renderer polish
are out of scope.

Evidence: [core stability audit](../research/2026-09-09-core-stability-audit.md)
(six read-only scouts, 2026-09-09). The daemon suite, `check-deps` and
`check-runtime` pass; this project is about field resilience and the
error-handling and duplication debt that keeps producing one-off fixes.

## Shape

Two prerequisites come first because every other ticket depends on being able
to see a failure: persisted diagnostics with a surviving process (CS-01) and
the mechanical error-model rules (CS-02). The connection deadlines and state
machine (CS-03), version skew (CS-04) and state-document versioning (CS-05)
are the user-visible failures. Consolidation (CS-06) is done as the vehicle for
CS-03 rather than as a separate refactor, and the fault harness (CS-07) proves
all of it against a real socket drop.

Relation to existing tickets: EFF-04 and EFF-05 own the runtime-ownership
migration and the five pending owners; CS tickets adopt their adapters rather
than re-deciding them. PERF-04 owns endurance testing; CS-07 owns the
fault-injection harness that PERF-04 later runs for hours. TEL-03 owns
configurable capture; CS-01 supplies the log file it exports.

| Ticket | Type | Status |
| --- | --- | --- |
| [CS-01 — Persist daemon diagnostics and survive fatal errors](issues/01-diagnostics-and-fatal-errors.md) | task | ready-for-agent |
| [CS-02 — Make the error model mechanical in Effect and Rust](issues/02-error-model-rules.md) | task | ready-for-agent |
| [CS-03 — Put a deadline on every connection wait and name the states](issues/03-connection-deadlines-and-states.md) | task | ready-for-agent |
| [CS-04 — Order build versions and refuse silent downgrade](issues/04-version-skew.md) | task | ready-for-agent |
| [CS-05 — Version and quarantine the state document](issues/05-state-document-versioning.md) | task | ready-for-agent |
| [CS-06 — Consolidate the stability idioms into shared modules](issues/06-consolidate-idioms.md) | task | ready-for-agent |
| [CS-07 — Fault-injection harness for reconnect and restart](issues/07-fault-harness.md) | task | ready-for-agent |
| [CS-08 — Reap the processes a worker leaves behind](issues/08-worker-process-reaping.md) | bug | ready-for-agent |
| [CS-09 — A refused stream object says why, instead of reading as a dead socket](issues/09-stream-refusal-carries-its-reason.md) | bug | ready-for-agent |
| [CS-10 — Every Worker that was running is working again after a reset](issues/10-work-resumes-after-reset.md) | feature | needs-triage |
| [CS-11 — An agent hears the daemon's sentence, not "Tend's agent tools are unavailable."](issues/11-agent-hears-the-refusal.md) | bug | done |
| [CS-12 — The full suite answers in minutes, not half an hour](issues/12-full-suite-in-minutes.md) | task | needs-triage |
| [CS-13 — The boot sweep's revive outlives the remote handover](issues/13-boot-revive-outlives-the-handover.md) | bug | needs-triage |
| [CS-14 — A remote spawn or revive waits for the agent to stand, not five seconds](issues/14-remote-spawn-waits-for-the-agent.md) | bug | done |
| [CS-15 — The hosting daemon revives what it stopped: an update needs no client](issues/15-the-hosting-daemon-revives-what-it-stopped.md) | feature | ready-for-agent |
| [CS-22 — No test races its result against a short real sleep](issues/22-tests-race-short-real-sleeps.md) | bug | done |
