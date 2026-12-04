ID: AFTER-04
Status: wontfix
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested
Spec: [After the first install](../spec.md)

# A fresh review of everything that went to main for the first install

**Why**: To get to an install Brian chose "One whole run and a walk through" over a second independent review of the whole join (FD-R39). Each piece was reviewed when it joined; nobody has read the whole (608 files against the previous main).

**What**: After he has tested: one isolated reviewer reads the whole change, then one pass of `/simplify`. Findings become tickets here.

**How it is proved**: A report with findings sorted fix now, follow-up, drop.

**Ref**: `backlog/decisions-2026-11-23.md` FD-R38 to FD-R40.

## Comments

- 4 Dec: closed, replaced by the whole-tree review of 4 Dec, [review-2026-12-04](../../review-2026-12-04/README.md). Brian, 4 Dec: "Close those 51."
