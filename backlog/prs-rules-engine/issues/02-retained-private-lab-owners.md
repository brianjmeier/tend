ID: RE-02
Status: ready-for-human
Type: task
Created: 2026-10-04

# Safely retire retained failed private lab owners

**Why** — Three older private test owners retained uncertain custody after failed experiments. Brian chose “Retain; finish PR” on 2026-10-04 rather than force cleanup from unverified process identities.

**What** — Establish and record a safe or manual disposition for `test-cooperative-lease-zcfvaG`, `test-cooperative-lease-Ekjbl0`, and `lease-g3-final-01` under this worktree's `.cache/rules-engine-lab/`, preserving their failed evidence. An absent release, zero direct children, or an old PID does not certify full teardown.

**How** — Reuse the authenticated owner boundary and independently proven identity-bound recovery only where current authority and declared-participant exit are actually established; otherwise request explicit manual disposition. No saved-PID/group signals, guessed descendants, privilege changes, installed setup changes, or erased claims; this follow-up no longer gates the verified Rules Engine PR under Brian's explicit retention decision.

**Ref** — `tests/acceptance/terminal.ts`; `docs/daemon-runtime-ownership.md`. Exact retained-root history and proof limitations accompany the parent Rules Engine delivery record.

## Comments

- 2026-10-04 (Brian): selected “Retain; finish PR (Recommended)” when asked whether to preserve these old failed owners and complete the verified PR/no-comments/checks/merge sequence. This authorizes retention and continued delivery, not historical forced retirement or a claim that the owners exited.
- 2026-10-04 (agent): requested simplification verification produced an additional failed root, `test-replacement-1FU2Ue`. The old lifecycle-test teardown removed `test-environment-U2h1AP` while its supervisor remained active, deleting the private terminal owner's control directory. An ordinary authenticated lab stop then recorded daemon exit 0 and endpoint removal but owner ENOENT; full retirement remains uncertified. Root/environment deletion now requires verified completion and the fresh ownership suite passes 33 tests. Preserve the new root/evidence without saved-PID signals; its disposition requires separate human review and is not covered by Brian's earlier three-root decision. See [the simplification pass record](../reviews/simplify-20261004.md).
