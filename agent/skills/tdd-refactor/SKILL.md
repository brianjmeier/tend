---
name: tdd-refactor
description: Test-driven refactoring workflow. Use when refactoring existing code and current behavior must be preserved. Locks down behavior first with characterization tests.
allowed-tools: read bash edit write
---

# TDD Refactor Workflow

## When to use
- Refactoring existing code
- Restructuring or extracting code
- Replacing an implementation while preserving behavior
- Any time the user says refactor, clean up, restructure, or rewrite with behavior preservation

## Cardinal rule
Never change the code to make a test pass during the characterization phase.

If a characterization test fails against current code, the test is wrong or incomplete. Update the test to match current behavior. If you discover a real bug, document it and keep the refactor separate from the bug fix.

## The cycle
1. Identify the refactor target
2. Audit existing test coverage
3. Write characterization tests
4. Run them green against current code
5. Discuss the refactoring approach
6. Apply the refactor
7. Run all relevant tests

## Rules
- Define what is being refactored and what behavior must not change.
- Find and run existing tests first.
- Characterize public behavior: inputs, outputs, side effects, and error behavior.
- Do not change production code during characterization.
- Present the refactor plan before implementation.
- Apply the refactor in small structural steps.
- If a test fails after refactoring, fix the refactor, not the test.

## Discovering bugs during characterization
- Do not fix them in the characterization phase.
- Document them in tests or notes.
- Tell the user and keep the refactor separate from the bug fix.

## Output expectations
- Define the target and preserved behavior.
- Summarize existing coverage and new characterization tests.
- Show that characterization tests were green before refactoring.
- Summarize the approved refactor plan.
- Show final test results after the refactor.
