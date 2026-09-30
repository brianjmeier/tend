# ST-34 — Retire the legacy Tend-context aliases

ID: ST-34
Status: ready-for-agent
Type: task
Created: 2026-09-26
Spec: [Stations](../spec.md)
Blocked by: [ST-32](32-installed-station-cutover.md), [ST-33](33-station-docs-and-gates.md)

## Problem

Temporary alias support prevents a safe rename from breaking an installed
author, but indefinite `defineContext`, `contextsDirectory` and two source
roots would leave two product vocabularies in code forever.

## Outcome

Current Tend code and new authored source use only Station; historical data
remains readable through an intentional migration boundary.

## Acceptance criteria

- [ ] Count legacy alias use in Tend, shipped examples, approved `ai-sharing`
  source and active native/remote installs. All supported authors have moved
  or received an explicit versioned migration path before removal.
- [ ] Remove deprecated SDK aliases, duplicate discovery inputs and
  compatibility branches only after the ST-32 receipt proves the installed
  source and remote state no longer need them. Retain necessary old-schema
  decoders and old-version error messages for supported upgrades.
- [ ] New source, generated declarations, CLI help, menus, protocol and
  current code have one station name. A scoped inventory explains every
  remaining `context` match (LLM, React, historical document or migration
  literal), and no current Tend-domain name is left under the old word.
- [ ] Prove old state upgrades through its version ladder, unsupported old
  authored source fails with an actionable migration error, and full local CI
  plus desktop/phone/remote smoke tests pass. Close only with a release and
  installed-version evidence, not a repository grep alone.

## Comments

2026-09-26 — This is the last ticket by design. Its gate keeps the initial
compatibility promise from becoming a permanent duplicate vocabulary.

2026-09-30 — Every alias to retire is listed in `packages/tend/src/aliases.test.ts` and the ADR. Still blocked by ST-32.
