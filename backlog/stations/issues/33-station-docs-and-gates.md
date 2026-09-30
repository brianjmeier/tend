# ST-33 — One station vocabulary in current docs and gates

ID: ST-33
Status: done
Type: task
Created: 2026-09-26
Spec: [Stations](../spec.md)
Blocked by: [ST-28](28-public-station-contract.md), [ST-29](29-authored-station-source.md), [ST-30](30-station-code-owners.md), [ST-31](31-versioned-station-state-and-wire.md)

## Problem

`docs/rebuild-plan.md` still defines Context as the Tend unit and its tree as
`~/.config/tend/contexts/`; ST-28 updates that governing contract first.
`AGENTS.md`, architecture, SDK examples, onboarding,
CLI help and tests mix the two names. A developer following current docs can
create legacy files even after the implementation is renamed.

## Outcome

Current instructions and executable examples consistently teach Station;
old literal identifiers appear only where history or compatibility requires.

## Acceptance criteria

- [ ] Check ST-28's governing rebuild-plan amendment against the implemented
  contract, then update AGENTS.md, architecture/domain docs, user onboarding,
  CLI help, source templates and
  current ADRs to name the Tend concept Station. Do not rewrite dated
  transcripts, historical review evidence, migration fixtures or literal
  third-party terms.
- [ ] Sweep tests for meaningful station-domain assertions while preserving
  legacy fixtures that prove upgrades. Add a small guard that classifies
  residual `context` uses as LLM, React, historical, protocol compatibility or
  a documented follow-up; avoid a crude repository-wide word ban.
- [ ] Verify generated documentation, examples, desktop/mobile builds, exact
  source packaging, typecheck, dependency/runtime checks and ordinary plain
  `bun test` shards. Record command/results in the ticket.
- [ ] The public instructions explain why a user may still find an old name
  in migration receipts until ST-34 closes, without teaching it as a second
  way to author a new station.

## Comments

2026-09-26 — `docs/rebuild-plan.md` is the law; implementation tickets must
keep their transition behavior consistent with it. This ticket closes the
cross-repository documentation and test sweep after those behaviors exist.

2026-09-30 — Current docs, AGENTS.md, README, CLI help, CI shard names and examples say station; dated ADRs, reviews and research stay as history. The ADR records every retained `context` literal and why.
