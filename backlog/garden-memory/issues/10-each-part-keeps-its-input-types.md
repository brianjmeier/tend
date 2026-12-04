ID: MEM-10
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# Each part of a toolkit keeps its tools' input types

**Why**: with two parts holding different tools, `defineToolkit` infers one type for all of them (`packages/tend/src/toolkit.ts:147`), so `reviewers.hold` takes `{[field]: Json}` and decodes its own input again, a malformed `reasons` reads as `[]` and is refused as NO_REASON, and part listeners need hand-written annotations. `review-loop` carries the same workaround.

**What**: infer each part on its own (or a `definePart` that captures its generic, as `fill` does), then drop `holdIn`'s second decode and the annotations.

**How it is proved**: a type test with two parts of different tools; `bun run check-types` with the workarounds removed.

**Ref**: the simplify pass of 4 Dec on `claude/garden-memory` (altitude 3).

## Comments
