ID: FG-14
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# An answer from a turn that began before a limit does not clear it

**Why**: An answer clears the known limits of its account however old its turn is. A long turn of one Tendy that ends normally just after another Tendy's refusal marked the same account erases that fresh mark, and the next message there costs one more refusal. Rare, and read in the code only.

**What**: An answer clears only limits marked before its turn began.

**How**: Compare the turn's start with the mark's stamp.

**How it is proved**: Two Tendies on one account: one is refused and marks it while the other's older turn ends with an answer; the mark stands.

- 4 Dec, 04:16 (FD-R564): filed from the second review of AFTER-289. Not begun.
- 4 Dec, 09:53 (FD-R565): his ruling asked again on his return; still needs-triage.
