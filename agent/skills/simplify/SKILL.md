---
name: simplify
description: Review current changes for reuse, quality, and efficiency, then apply worthwhile simplifications. Use when the user asks for /simplify, simplify, code-simplifier, or to make recent changes simpler.
license: MIT
compatibility: codex
---

# Simplify Current Changes

## When To Use

- The user asks for `/simplify`, `simplify`, or `code-simplifier`.
- Recent edits should be reviewed for simpler, smaller, or more maintainable alternatives.
- Before shipping a change, when a simplification pass is useful.

## Workflow

### Phase 1: Identify The Change Set

1. Use `git diff --cached` if there are staged changes. Otherwise use `git diff`.
2. If there are no git changes, review the files the user mentioned or the files edited earlier in the conversation.
3. Keep the scope tight: simplify touched code first.

### Phase 2: Review From Three Lenses

Use available Codex delegation/subagents if present. If not, perform the three passes yourself, keeping each lens separate:

1. **Reuse reviewer**: missed existing utilities/helpers, duplicated logic, inline logic that should use existing abstractions.
2. **Quality reviewer**: redundant state, parameter sprawl, copy-paste variation, leaky abstractions, stringly typed code, unnecessary nesting/comments.
3. **Efficiency reviewer**: unnecessary work, missed concurrency, hot-path bloat, recurring no-op updates, unnecessary existence checks, memory/cleanup issues, overly broad operations.

Give every reviewer/pass the same scoped diff and enough context to inspect exact changes.

### Phase 3: Aggregate Findings

1. Combine and de-duplicate findings.
2. Keep only concrete, worthwhile simplifications.
3. Skip false positives and low-value nits without arguing about them.

### Phase 4: Fix Directly

Apply worthwhile simplifications in the main session.

Guidelines:

- Prefer reusing existing utilities over adding new abstractions.
- Avoid speculative refactors outside the touched scope unless clearly necessary to simplify the change.
- Preserve behavior unless a finding clearly identifies dead or redundant work.
- Keep changes surgical and easy to review.

### Phase 5: Report

Briefly summarize:

- What you simplified.
- What you intentionally left unchanged.
- Any residual risk or follow-up.

Be concise and practical.
