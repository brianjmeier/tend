ID: AFTER-253
Status: wontfix
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# The fake garden accepts a role that picks a base toolkit's tools, and the daemon refuses it

**Joined into AFTER-266** (The fake garden lands and moves unlike the real one) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: a role under test named tools of Upkeep, which is a base toolkit. Every test through `garden` from `tend/testing` passed. The daemon refused the role at start: a base toolkit's tools are held by every role without picking them. The fault showed only on the daemon's bench, two commits later (3 Dec, the keeper slice).

**What**: the fake garden refuses what the daemon refuses, in the same words, so a role's file is proved by the tests a toolkit author runs.

**How**: the check lives in one function that both the daemon and the fake garden call, as `openAsksOf` and `fetchedIn` do for their reads.

**How it is proved**: a role that picks a base toolkit's tool is refused by `garden` with the daemon's words; the daemon's own test of that refusal still passes.

- 3 Dec, 04:31 (FD-R517): filed, not built.
- 4 Dec: joined into AFTER-266. Brian, 4 Dec: "Merge the 16 into 9."
