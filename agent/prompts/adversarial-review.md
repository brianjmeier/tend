---
description: Run selectable adversarial reviewers against a diff, feature, plan, or workflow
---

Run adversarial review for: $@

First gather scope with read-only context: current diff, relevant files, plan, or feature description.

Ask which reviewers to run unless the user already specified them:
- `security-reviewer` for data leakage, auth/RLS, tenant isolation, secrets, and public surfaces.
- `prompt-injection-reviewer` for untrusted content, tool boundaries, agent workflows, RAG/search, and exfiltration.
- `failure-mode-reviewer` for retries, idempotency, recovery, concurrency, observability, and cleanup.
- `abuse-case-reviewer` for user bypasses, agent misuse, unsafe incentives, and business-rule edge cases.

Run selected reviewers with `subagent` in parallel when independent.

Rules:
- Reviewers stay local/dev.
- Ask before exploit-style testing or production-adjacent commands.
- Never reveal secret, credential, customer document, or PII contents.
- Return findings only, not fixes.

Final output:
- Findings grouped by reviewer.
- Shared themes or duplicates.
- Verdicts.
- Recommended next planning step, if findings require changes.
