ID: REV-06
Status: needs-info
Type: question
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# A plain deny under a reserved word or another shell stays a refusal

**Why**: Safety refuses a denied command, but under `!`, `( )`, `{ }`, `if/then`, `while/do`, `case`, `exec`, `builtin`, `eval`, `sh -c` or `sudo` a plain deny is sent to the reviewer instead (an absolute deny stays refused). `toolkits/safety-rules/wrappers.test.ts` pins only that such a line is never allowed. Whether it should be refused outright is his call.

**What**: His ruling, then the classifier and the test brought to it.

**How it is proved**: The seeded test in `wrappers.test.ts` asserting `deny` for the reserved cases too.

**Ref**: [Verification, item 1](../evidence/verification-opportunities.md).

## Comments
