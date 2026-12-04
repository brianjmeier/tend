ID: MEM-14
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# review.post takes its findings as fields

**Why**: findings arrive as free text and are recovered with a `path:line` pattern (`tests/own/toolkits/reviewers/findings.ts`); the shape is restated in four refusals, while `review.post`'s says (`toolkits/review/index.ts:15`) never names `path:line`. Agents learn the format by being refused.

**What**: `review.post` takes `{ opening, findings: [{ path, line, words }] }`; the schema says the shape once and code checks it.

**How it is proved**: the findings tests pass against fields; the refusals for an uncited line go.

**Ref**: the simplify pass of 4 Dec on `claude/garden-memory` (altitude 7).

## Comments
