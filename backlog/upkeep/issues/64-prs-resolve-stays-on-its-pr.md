# UPK-64 — actions.prs.resolve only touches the named PR's own review threads

ID: UPK-64
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

Report R-121. `actions.prs.resolve` resolved or unresolved whatever thread ids it was given. Thread ids are global GraphQL node ids, so any session could flip threads on any PR in any repository the gh user can reach, past the station's managed-repository scoping. reply, pending-review moves and dismiss were already scoped; resolve was the one write that was not (`examples/stations/brian/stations/prs/writes.ts`, the loop calling `setResolved` with no membership check).

## What

- resolve loads `threadsOf(repo, pr)` once and refuses each id not among that PR's threads as a per-item result, touching only the members. The check itself landed first in 209f994 (UPK-61 hardening) with its own copy of the sentence; this ticket routes it through the shared helper and adds the pins below.
- reply and resolve build the refusal from one helper, `notOnPr`, so the wording cannot drift: `#N has no review thread <id>. actions.prs.view({ pr: N, include: ["threads"] }) lists its threadIds and commentIds.` (reply's existing sentence, unchanged).
- Tests pin: a mixed batch resolves only the PR's thread and never mutates the foreign id; only foreign ids change nothing; reply and resolve answer the same words; dismiss addresses the review under the PR's own REST path; pending moves use only the caller's own pending review on that PR.

## Comments

- Landed in the commit "fix(prs): resolve only touches the named PR's own review threads". Size: reload.
