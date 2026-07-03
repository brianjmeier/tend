---
name: improve-codebase-architecture
description: Improve architecture, find deepening opportunities, and analyze module depth, ownership boundaries, coupling, seams, and simplification paths. Use when asked to improve codebase architecture, review module design, reduce accidental complexity, or identify structural opportunities after diagnosis or feature work.
---

# Improve Codebase Architecture

Use this skill to turn vague architecture discomfort into concrete, scoped improvements.

## Workflow

1. Identify the target boundary: package, feature area, module, route, service, or workflow.
2. Read current code before proposing changes. Start with entrypoints, public APIs, callers, tests, and recent diffs.
3. Map responsibilities:
   - What owns the domain concept?
   - What is the public contract?
   - Which modules depend on which other modules?
   - Where is behavior duplicated, split, or hidden behind unclear names?
4. Evaluate depth:
   - Prefer modules that hide meaningful complexity behind a small, stable interface.
   - Flag shallow wrappers that add indirection without reducing complexity.
   - Flag wide modules that mix unrelated responsibilities.
5. Evaluate seams:
   - Test seams should exercise production code, not mocks of owned code.
   - Runtime seams should match real ownership boundaries, not incidental file layout.
   - Dependency injection is useful at external boundaries; it is not an excuse to hollow out owned behavior.
6. Separate findings:
   - Correctness or safety issue: fix or ticket with urgency.
   - Architecture improvement: propose the smallest reversible change.
   - Cleanup preference: defer unless it unblocks the requested work.
7. Produce a concrete plan:
   - Current pain.
   - Proposed ownership boundary.
   - Files likely touched.
   - Migration order.
   - Tests or checks proving behavior is unchanged or improved.

## Guardrails

- Do not perform broad rewrites just because the current shape is imperfect.
- Prefer one vertical slice over a sweeping abstraction.
- Keep existing product behavior stable unless the user asks for behavior change.
- Preserve repo conventions and naming unless the current names actively obscure domain meaning.
- When architecture docs or ADRs exist, read and update them if the proposal changes a source of truth, public API, persistence model, authorization boundary, or domain vocabulary.

## Output

Return findings in priority order, then a small implementation plan. When implementing, verify with the narrowest tests that cover the affected public behavior.
