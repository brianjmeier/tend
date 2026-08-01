# 07 — Contexts-dir backup hazard

Type: task
Status: open

## Question

Stop a backup directory inside `~/.config/tend/contexts/` from bricking every
context via `duplicate-context-id`.

## Spec

Smallest fix, at the enumeration (`src/runtime.ts:782-789`, `listDirectories`):
skip directory names that start with `.` or contain `.bak`
(case-insensitive), with a comment naming the incident (HANDOFF.md:213-218 —
the live install keeps `contexts.bak-…/` as a *sibling* for exactly this
reason). Discovery is single-level, so nested backups are already invisible;
the hazard is the first-level copy.

**Not** re-scoping duplicate-id failure: it is already per-id
(`model.ts:429-433, 540-551`; runtime skip at `runtime.ts:1755-1758`); the
catastrophe was every id duplicated at once, which the filter removes at the
source. Electing a "winner" among true duplicates has no principled answer.

## Tests

runtime.test.ts: a `foo.bak/tend.context.ts` clone of an active context id is
ignored (context stays active, no `duplicate-context-id`); a dot-directory is
ignored; two genuine sibling duplicates still raise `duplicate-context-id`
(regression guard).
