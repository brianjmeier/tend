ID: PLUG-20
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# The fake garden lands and moves unlike the real one

**Why**: Left by the two independent reviews of `tend.land()` (AFTER-259), 3 Dec. A toolkit's tests run on the fake garden, and where the fake answers what the daemon would not, a bug passes every test: AFTER-262 is one that reached Brian this way the same day. The reviews found the fake's landing and worktree moves drift from the real repository.

**What**: A toolkit's test on the fake garden can meet every answer of `tend.land()` and `tend.moveWorktree()` the daemon can give, and the shared contract holds the two to it.

**How**: The fake's `land` always names `main` and has no unreachable answer (`packages/tend/src/testing/garden.ts` near `:1224`); its `moveWorktree` keeps the old head (near `:1243`); it models no detached head, no branch switched by hand and no rebase under way, so none of the landing's refusals for those can be met in a toolkit's test. The fake repository already models them (`packages/repo/src/fake.ts:264`). Also from the same reviews, in the real one: a default branch that moved past the head between the fetch and the push answers "rebase … land again" once (`packages/repo/src/real.ts:752`), which is true but could be retried inside the act. Put each as a rule in `packages/tend/src/testing/contract.ts`, which runs on both.

**How it is proved**: Contract tests, run on the fake garden and on the bench: a landing from a detached head, from another branch than the recorded one, with a rebase under way, and with the remote out of reach, each answering the same on both.

- 3 Dec, 10:43: filed from `tend-LAND-REVIEW-2.md` in the lead's side folder; the landing itself may land without it.
- 3 Dec, 11:03: one more of the same kind, from the independent review of AFTER-262 (`reviewer-repo-REVIEW.md`): the fake reads whether a repository is chosen at Home only (`packages/tend/src/testing/garden.ts` near `:903`), the daemon per garden (`apps/daemon/src/runtime/index.ts:687`); it changes the words a reading role gets for an edit.

## Joined from AFTER-187: The test stand-in for a garden uses the real once and helper rules

**Why**: `packages/tend/src/testing/garden.ts` stands in for the daemon in toolkit tests. Since GDN-07 it shares the start's refusals in `starting.ts` and `namedByTheTool`, but it keeps its own once scope and its own helper rules, so a toolkit test can pass on the stand-in where the daemon refuses. Second review of 1 Dec, the builder's finding 9.

**What**: The stand-in keeps once keys and judges a helper's start by the same code the daemon does.

**How**: Move the daemon's once matching and helper rules into a module both import, then point the stand-in at it. A contract test runs the same once and helper cases against the stand-in and the daemon and expects the same answers.

## Joined from AFTER-253: The fake garden accepts a role that picks a base toolkit's tools, and the daemon refuses it

**Why**: a role under test named tools of Upkeep, which is a base toolkit. Every test through `garden` from `tend/testing` passed. The daemon refused the role at start: a base toolkit's tools are held by every role without picking them. The fault showed only on the daemon's bench, two commits later (3 Dec, the keeper slice).

**What**: the fake garden refuses what the daemon refuses, in the same words, so a role's file is proved by the tests a toolkit author runs.

**How**: the check lives in one function that both the daemon and the fake garden call, as `openAsksOf` and `fetchedIn` do for their reads.

**How it is proved**: a role that picks a base toolkit's tool is refused by `garden` with the daemon's words; the daemon's own test of that refusal still passes.

- 3 Dec, 04:31 (FD-R517): filed, not built.

## Joined from AFTER-254: The fake garden's roster is not in the daemon's order

**Why**: the daemon lists Tendies in the order they started, and a Tendy that takes a role keeps its place (`apps/daemon/src/tendies/index.ts`). The fake garden moves an entry to the end on every change (`packages/tend/src/testing/fakes.ts`, `fakeRoster.put`), so also on every turn's end and every role change. Toolkit code that reads the roster's order passes on the fake and does something else on the daemon. An independent review found it on 3 Dec: a rule "the first Tendy in the role" was green in every test and wrong on the daemon.

**What**: the fake garden's roster keeps start order, and a change leaves an entry where it is.

**How**: `fakeRoster.put` replaces in place; only a new entry goes to the end. If a test relied on the old order, it was relying on the fault.

**How it is proved**: the garden contract (`packages/tend/src/testing/contract.ts`) gains: three Tendies start, the first ends a turn and takes a role, and the roster is still in start order; it runs against the fake and the daemon.

- 3 Dec, 04:31 (FD-R517): filed, not built.

## Comments

- 4 Dec: joined from AFTER-187, AFTER-253, AFTER-254, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."
