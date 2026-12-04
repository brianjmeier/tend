ID: MEM-15
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# One reader loop for findings, whoever left them

**Why**: the checker part in Reviewers (`checking.ts`, `index.ts`) is a second copy of pr's reading flow (`toolkits/pr/reading.ts`): its own unread and judge, the same verdicts as `FINDING_VERDICTS`, the same "judge only the one shown" refusals, its own life listener and a second skill. A fix to the reader's life must be made twice.

**What**: pr's reading part takes a source of findings (comments on GitHub, or a draft a toolkit keeps), and Reviewers hands its draft to it.

**How it is proved**: the tandem tests and pr's reading tests pass on the one loop.

**Ref**: the simplify pass of 4 Dec on `claude/garden-memory` (altitude 8).

## Comments
