---
name: tdd-bug-fix
description: Test-driven bug fix workflow. Use when fixing bugs, closing security gaps, or tightening invariants. Enforces red-green-refactor and keeps the user in the loop on solution choice.
allowed-tools: read bash edit write
---

# TDD Bug Fix Workflow

## When to use
- Fixing a confirmed bug or security vulnerability
- Tightening an invariant
- Closing a gap found during review
- Any time the user says something should be blocked or should not be possible

## The cycle
1. Understand the invariant
2. Write a test that asserts it
3. Run it and watch it fail
4. Discuss the fix with the user
5. Implement the minimal fix
6. Run the test and watch it pass
7. Run adjacent tests

Do not skip the red phase. Do not implement the fix before the user agrees on the approach.

## Rules
- State the invariant in plain language first.
- The test is the spec.
- Exercise the real system when possible, not mocks.
- Verify the test fails for the right reason before fixing anything.
- Present concrete fix options with tradeoffs before implementation.
- Touch only what is needed to make the test pass.
- Run the exact test again after the fix, then run adjacent tests.

## Common mistakes
- Fixing before testing
- Weakening the test to fit the fix
- Testing implementation details instead of behavior
- Skipping the discussion step

## Output expectations
- State the invariant clearly.
- Show the failing test command/output summary.
- Present fix options and recommendation.
- After implementation, show the passing test command/output summary.
- List adjacent tests run.
