---
description: Interview-driven implementation workflow using scout, planner, plan-reviewer, builder, and reviewer
---

Use this workflow for: $@

## Phase 1: Scout

Use the `subagent` tool with `agent: "scout"` to investigate the request.

Task:
Explore the codebase for: $@

Return files read, architecture, key patterns, uncertainty, and where to start. Identify relevant kept skills from `AGENTS.md`, especially domain, testing, frontend, review, or workflow skills that match the task.

## Phase 2: Plan And Interview

Use `planner` with the scout output. The planner must gather context, interview the user, and produce a worker-ready implementation plan.

Do not continue to build until the plan is final and the user has answered material questions.

## Phase 3: Plan Review

Use `plan-reviewer` on the final plan. Address any `request_changes` findings before building.

## Phase 4: Build

Use `builder` only with the approved plan. Builder must stop on design drift, new scope, ADR impact, or conflicting evidence.

Builder must run relevant checks and unit tests frequently. For UI/full-stack milestones, run or request E2E/smoke validation when available.

## Phase 5: Review

Use `reviewer` on the final diff. The review must use `Scope / Bugs / Tests / Quality / Verdict` and prioritize scope leakage before ordinary bugs.

If security, prompt injection, operational failure, or abuse-case risk is plausible, ask whether to run the relevant adversarial reviewer(s): `security-reviewer`, `prompt-injection-reviewer`, `failure-mode-reviewer`, `abuse-case-reviewer`.

## Final Output

Return:
- What changed.
- Verification run.
- Review verdict.
- Open risks, blockers, or deferred large refactors.
