ID: REV-04
Status: done
Landed: 9a67c597c0cd15458af7095d491c273065a1b9da
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# The fake garden suggests the closest calls the way the daemon does

**Why**: For an unknown call the daemon suggests from the caller's role tools (`apps/daemon/src/runtime/index.ts`), the fake garden from every call (`packages/tend/src/testing/garden.ts`). PLUG-20 rules the twin answers only what the daemon would.

**What**: A contract case in `packages/tend/src/testing/contract.ts` for an unknown call by a Tendy wearing a role, run on both hosts, and the fake brought level.

**How it is proved**: The case red on the fake first, green on both.

**Ref**: [Skeptic, candidate 1](../evidence/debate-skeptic.md).

## Comments
