# UPK-538 — A note author can answer comments and an advisor can illustrate a result

ID: UPK-538
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P2

## Why

The comment letter sent a Fixer to missing tools. An advisor could not draw its explanation.

## How it is proved

Exercise comment replies and resolution for note authors, plus drawing and reading a diagram as an advisor. Leave the board’s ownership checks intact.

## Reports

Devbox, 2 filings. Last revision and report key prefix for each group

- 26 `b21768d7a901`
- 103 `7a1546a1ae41`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. Fixers can read, reply to and resolve comment threads. The advisor can draw and read a diagram and inspect the regions its board tools use. Tests check the roles and read back a graph from the advisor’s own board.

Proof in `tests/own/toolkits/step-back/index.test.ts`, `roles/fixer/index.test.ts`.
