---
description: Focused review of the current changes
---
Review the current changes concisely.

Use `git diff --cached` if there are staged changes. Otherwise use `git diff`.

Focus on:
- correctness and regressions
- security/privacy issues
- error handling gaps
- missing or weak tests
- unnecessary complexity

Output format:
1. Findings first, ordered by severity
2. If there are no major issues, say that clearly
3. End with a short residual-risk summary
