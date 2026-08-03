# The six-verb rebuild

The spec is `docs/rebuild-plan.md` — whole, decided, and the only source.
This directory is the builder's charter: the plan's §13 requirements cut
into tickets and sequenced. The plan states what must be true; these
files state the order chosen and track the landings.

Every ticket lands green on the §3 gates:

- `bun test` — 0 fail
- `bun run check-types`
- `bun run build:sidecar && bun run build`
- `cargo test` from `src-tauri/` — 0 fail

Baseline at charter (2026-08-03): 332 bun / 0 fail · tsc clean · both
builds pass · 67 cargo / 0 fail.

## Sequence

| Arc | Tickets | Plan §13 bullet |
| --- | --- | --- |
| A — walking skeleton | 01–06 | "A walking skeleton" |
| B — sessions | 07–11 | "Sessions" |
| C — cards + views | 12–13 | "Cards + views" |
| D — agents | 14 | "Agents hold the SDK" |
| E — templates | 15–16 | "The template contexts" |
| F — machines | 17 | "Machines" |
| G — daily driver | 18 | "The daily driver" |

Order rationale: the skeleton proves the spine (document → wire →
hosting → render) before anything rides it; sessions before cards
because cards decorate sessions; views before templates because the
workers template is the views proof; agents after commands because
tools are mostly commands; ssh late because every verb must already
have its one implementation; cutover last because it is destructive
and needs Brian.

## The between-arcs gate

Brian's standing rule (2026-08-03): when an arc completes and before the
next one opens, two Fable 5 subagents sweep the arc's diff — a simplify
pass (reuse, altitude, dead weight) and a review pass (correctness,
invariants, silent failures). Verified findings are fixed and land green
before the next arc's first ticket is claimed.
