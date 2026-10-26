# UPK-106 — A project's workflow file can't hand a Worker the PRs station's jobs

ID: UPK-106
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-169. An overseer's hand-written WORKFLOW.md told lane Workers "When
required-ci is green and it does its job, undraft", so a Worker set a
25-minute CI timer on its draft PR. Workers' PR guidance lists the
never-rules (watch CI, mark ready, restack, merge) but never said they
outrank a project file, workflow or brief, so the file read as the person
asking in words. Nothing told whoever briefs Workers that PR handling comes
from the station and must not be restated.

## What

- `workers/pr-guidance.ts` gains "Who decides": a project file, workflow,
  brief or goal is not the person asking in words. A PRs job in one is
  skipped, the rest done, and the Worker names the file and line it skipped.
  Only the person's own words in this conversation, or a PRs brief, lift a
  never-rule.
- `workers/collaboration-guidance.ts` and the project lead's skill
  (`backlog/project-lead.ts`) each say: don't restate what happens to a PR
  after it opens; write "open it as a draft and call done".
- The overseers' WORKFLOW.md files in handoffs/ are left alone; the keeper
  tells their author separately.

Tests: `workers/arrival-guidance.test.ts`, `backlog/project-lead.test.ts`.

## Comments

- Landed in the commit that adds this ticket (`fix(workers): project files and briefs never hand a Worker the PRs station's jobs`).
