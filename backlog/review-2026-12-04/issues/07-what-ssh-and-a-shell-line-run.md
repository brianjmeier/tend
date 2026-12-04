ID: REV-07
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# What ssh, find's sh -c and parallel's arguments run is judged

**Why**: After the wrapper fix: `ssh *` still allows any remote command (`ssh host rm -rf ~`), and `find . -exec sh -c '…'` and `parallel ::: 'rm -rf ~'` go to the reviewer without reading what they run.

**What**: Read ssh's remote command as a line (after its options and host) and judge it; read `sh -c`'s argument the same way inside a finder's clause.

**How it is proved**: Cases in `wrappers.test.ts`: a denied remote command refused, an allowed one allowed.

**Ref**: Wrapper fix on this branch (`fix(safety-rules): judge what a wrapper or find -exec runs`).

## Comments
