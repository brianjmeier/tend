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
| [CS-01 — Persist daemon diagnostics and survive fatal errors](issues/01-diagnostics-and-fatal-errors.md) | task | done |
| [CS-02 — Make the error model mechanical in Effect and Rust](issues/02-error-model-rules.md) | task | done |
| [CS-03 — Put a deadline on every connection wait and name the states](issues/03-connection-deadlines-and-states.md) | task | done |
| [CS-04 — Order build versions and refuse silent downgrade](issues/04-version-skew.md) | task | done |
| [CS-05 — Version and quarantine the state document](issues/05-state-document-versioning.md) | task | done |
| [CS-06 — Consolidate the stability idioms into shared modules](issues/06-consolidate-idioms.md) | task | done |
| [CS-07 — Fault-injection harness for reconnect and restart](issues/07-fault-harness.md) | task | done |
| [CS-08 — Reap the processes a worker leaves behind](issues/08-worker-process-reaping.md) | bug | ready-for-agent |
| [CS-09 — A refused stream object says why, instead of reading as a dead socket](issues/09-stream-refusal-carries-its-reason.md) | bug | ready-for-agent |
| [CS-10 — Every Worker that was running is working again after a reset](issues/10-work-resumes-after-reset.md) | feature | needs-triage |
| [CS-11 — An agent hears the daemon's sentence, not "Tend's agent tools are unavailable."](issues/11-agent-hears-the-refusal.md) | bug | done |
| [CS-12 — The full suite answers in minutes, not half an hour](issues/12-full-suite-in-minutes.md) | task | needs-triage |
| [CS-13 — The boot sweep's revive outlives the remote handover](issues/13-boot-revive-outlives-the-handover.md) | bug | needs-triage |
| [CS-14 — A remote spawn or revive waits for the agent to stand, not five seconds](issues/14-remote-spawn-waits-for-the-agent.md) | bug | done |
| [CS-15 — The hosting daemon revives what it stopped: an update needs no client](issues/15-the-hosting-daemon-revives-what-it-stopped.md) | feature | ready-for-agent |
| [CS-16 — A hosted transfer refuses once per source change](issues/16-hosted-transfer-refused-once-per-change.md) | bug | needs-triage |
| [CS-17 — A SIGTERM during discovery exits zero](issues/17-sigterm-during-discovery-exits-zero.md) | bug | ready-for-agent |
| [CS-18 — A machine refusal names its failed check](issues/18-machine-refusal-names-its-check.md) | bug | ready-for-agent |
| [CS-19 — The daemon answers a split request body](issues/19-split-request-body-reset.md) | bug | ready-for-agent |
| [CS-20 — A hosted Worker's first landing press does not falsely say no daemon](issues/20-false-no-daemon-after-press.md) | bug | ready-for-agent |
| [CS-21 — Context boards survive reconciliation](issues/21-context-boards-survive-reconciliation.md) | bug | done |
| [CS-22 — No test races its result against a short real sleep](issues/22-tests-race-short-real-sleeps.md) | bug | done |
| [CS-23 — Committed mail survives a restart](issues/23-committed-mail-stranded-across-restart.md) | bug | needs-triage |
