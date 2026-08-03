# 06 — Sweep: examples, docs, dead keys, size report

Status: open

## Charter

The tree tells the truth about itself after slices 01–05, and the map gets
its closing size report.

## Scope

- Examples directory: only contexts that compile and mean something remain;
  each survivor's README says what it shows. Deleted contexts are listed in
  the Answer as the rebuild's example backlog.
- Docs truth pass: `README.md`, `CONTEXT.md`, `docs/core-direction.md`,
  `AGENTS.md`, `design-qa.md` — remove/mark claims about deleted subsystems
  (board, intake, companions, homes, supervisedLoop, agent status tools).
  Where a doc is mostly about a deleted thing, delete the doc. Point forward
  to `docs/five-verbs.md` once, from README.
- `tend/site`: do NOT redesign; add a single truth note to the ticket Answer
  listing landing claims now stale (board act, any others) for the rebuild's
  landing pass. Site deploys only when Brian pushes.
- Dead settings keys, dead wire-vocabulary entries, dead uds fixtures, dead
  visual-harness states, dead scripts.
- Regenerate `install-context-types` output shape if slice 05 did not.
- Size report in the Answer and on the map: `git diff --shortstat
  da96f33b..HEAD`, bun/cargo test counts before (941/110) and after, and a
  one-line "what bedrock remains" inventory.

## Gates

`bun test` 0 fail · `bun run check-types` · full Rust gates if any
`src-tauri` file moved.

## Answer

(unwritten)
