ID: MEM-13
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# Core reads what any hosted Tendy's worktree changed

**Why**: `memory.snapshot` runs four git processes per hosted Tendy for its remote, branch and changed paths, though core's `tend.worktree()` already resolves remote and branch for the caller; the env handed to git is spelled in three toolkits; Reviewers parses the `origin` URL again to recover a repository core models (`guardians.ts`).

**What**: a core read of any hosted Tendy's worktree, with the repository as core models it and the paths changed since the default branch (in `packages/repo`).

**How it is proved**: the snapshot tests pass reading it; no toolkit runs git for it.

**Ref**: the simplify pass of 4 Dec on `claude/garden-memory` (altitude 6).

## Comments
