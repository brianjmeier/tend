# S5 findings

The full check analyzes all nine station directories. Only Backlog has findings.
No station code was changed in S5. These findings keep `check-station-rules` red
for the reviewer’s S5b decision; there is no allowlist or skip.

The CLI prints each distinct source finding once. This report retains every
affected rule and its entry call sites.

## backlog

- `examples/stations/brian/stations/backlog/rules.ts:33: cannot see what createHash("sha256").update reads` — rule `isNotMuted`.
  - Entry: `examples/stations/brian/stations/backlog/rules.ts:87`.
- `examples/stations/brian/stations/backlog/rules.ts:33: cannot see what createHash("sha256").update reads` — rule `isNotHandled`.
  - Entry: `examples/stations/brian/stations/backlog/rules.ts:87`.
- `examples/stations/brian/stations/backlog/rules.ts:33: cannot see what createHash("sha256").update reads` — rule `isNotGivenUp`.
  - Entry: `examples/stations/brian/stations/backlog/rules.ts:87`.
- `examples/stations/brian/stations/backlog/rules.ts:95: cannot see what specced reads` — rule `isSpecced`.
  - Entry: `examples/stations/brian/stations/backlog/tend.station.ts:11`.
  - Entry: `examples/stations/brian/stations/backlog/testing/board.ts:132`.
  - Entry: `examples/stations/brian/stations/backlog/testing/board.ts:173`.
  - Entry: `examples/stations/brian/stations/backlog/testing/board.ts:179`.
  - Entry: `examples/stations/brian/stations/backlog/testing/board.ts:184`.
  - Entry: `examples/stations/brian/stations/backlog/view.ts:82`.

## Clean stations

`pantry`, `prs`, `retrospective`, `safety`, `shells`, `tunnels`, `upkeep`, `workers`.

PRs has no analyzer problems, closure-shape violations, impure reads or mutable
module state findings.

## Full check timing

`/usr/bin/time -p env -u CLAUDECODE /opt/homebrew/bin/bun run check-station-rules`
returned exit 1 for the Backlog findings: real 1.66 s, user 4.75 s, sys 0.23 s.
