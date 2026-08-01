# 07 — Contexts-dir backup hazard

Type: task
Status: resolved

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

## Answer

Shipped in `051174be`, exactly the spec — one filter, three tests.

`discoverContexts`'s enumeration (`src/runtime.ts`, `listDirectories`) drops a
directory before it is ever looked into:

```ts
const isBackupOrHidden = (directoryName: string) =>
  directoryName.startsWith(".") ||
  directoryName.toLowerCase().includes(".bak")
```

A seven-line comment above it names the incident (HANDOFF.md's install notes,
the sibling-backup rule) and records why the first level is the whole hazard.
Duplicate-id handling was not touched.

Tests, all in `runtime.test.ts` beside the existing cold-start ambiguity test:

- *a .bak copy of a context leaves the original active* — `workers.bak-20260730`
  clones id `workers`; the snapshot is one active context with no issue.
- *a dot-directory in the contexts directory is never a context* — `.scratch`
  holds a valid, distinctly-identified context and never appears.
- *a backup-looking name without .bak is still a real context* — `workers` and
  `workers-backup` both claim `workers` and still conflict. It guards the exact
  line the filter draws: `-backup` is a name someone means, `.bak` is not.

Gates: `bun test` **838 pass / 0 fail** (835 + these 3), `bun run check-types`
clean. No Rust, renderer or wire surface touched.

Two notes, neither a decision:

- The lowercase `.includes(".bak")` also catches `.backup`, `.bak2`,
  `x.BAK.old` — intended, and the reason the third test exists.
- A dot-directory was never enumerable as a *context*, but nothing had said so.
  It does mean a context directory may not begin with `.`, which is now true by
  rule rather than by accident.
