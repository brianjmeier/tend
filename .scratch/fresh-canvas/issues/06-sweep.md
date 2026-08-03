# 06 — Sweep: examples, docs, dead keys, size report

Status: superseded by 07

## Charter

The tree tells the truth about itself after slices 01–05, and the map gets
its closing size report. Expanded by Brian 2026-08-02: *"also, delete old
historical docs that might confuse us in the future."*

## Historical docs purge

**The principle: a doc survives only if it describes the tree as it stands
or the architecture it is becoming (`docs/five-verbs.md`). Plans, briefs,
proposals, audits, findings, smoke records, and completed maps are deleted,
not marked — git is the archive.** A future session that reads a surviving
doc must never be led toward deleted machinery.

Known inventory (verify against the tree at sweep time; slices 01–05 may
have taken some already):

- `docs/`: `agent-boards-plan.md`, `board-api.md`, `board-briefs.md`,
  `canvas-session-refs-brief.md`, `context-storage-seam.md`,
  `context-tools-and-companions.md`, `context-ui-proposal.md`,
  `devbox-container.md`, `devbox-test-plan.md`, `implementation-reset.md`,
  `local-test-findings-2026-07-25.md`, `local-test-plan.md`,
  `pr-babysitter-smoke-a.md`, `pr-babysitter-smoke-b.md`,
  `rebuild-backlog.md`, `remote-daemon-briefs.md`, `remote-daemon-plan.md`,
  `ui-design-lock.md`, and every `ui-audit-*` file/directory — all deleted.
- `prototypes/shared-canvas/` — deleted (the checkpoint branch keeps it).
- `tmp/` — every `handoff-*` and stale plan file; empty the directory.
- `.scratch/two-props-daily-driver/` — the completed map and its 19 tickets,
  deleted whole (frozen forever at `da96f33b`).
- `HANDOFF.md` — cut everything below the NEWEST DIRECTION section
  (currently kept "for archaeology" — Brian overruled: archaeology goes);
  what remains is the current direction alone, rewritten to post-demolition
  truth.
- Stay-list (not historical): `docs/five-verbs.md`, `docs/agents/`
  (tracker/skill tooling in active use), `design-qa.md` (truth-passed, not
  deleted — it is the living design reference), `.scratch/fresh-canvas/`
  (the active map), README/CONTEXT/AGENTS (truth-passed per below).
- Judgment call, flag in the Answer for Brian: `docs/core-direction.md` —
  the product thesis. Default: fold the few load-bearing doctrine lines
  (e.g. "workflows are user configuration, never Tend product concepts")
  into `docs/five-verbs.md` or README, then delete the file; keep it only
  if something substantial has no home.
- `docs/examples/` — inspect; keep only if it documents surviving examples.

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
