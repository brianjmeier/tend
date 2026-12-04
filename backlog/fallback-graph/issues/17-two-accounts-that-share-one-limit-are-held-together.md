ID: FG-17
Status: needs-triage
Type: research
Created: 2026-12-04
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# Two accounts that share one limit are held together

**Why**: On 3 Dec the first two accounts of the map, two sign-ins of one program, were both marked with the program's words about an individual spend limit. That was one refusal charged to four accounts (AFTER-289, fixed), so it does not show whether the two really draw on one limit. If they do, a move from the first to the second costs the person one more refusal he reads every time, and the map's second card is no fallback at all.

**What**: It is known whether those two accounts share a limit. If they do, a limit on one holds both and the Tendy moves straight to the first card that does not share it.

**How**: First find out without spending: after the next real limit on the first account, read on the devbox (names, marks and times only) whether a try on the second is refused with the same reset. Only if they share: accounts can be declared as drawing on one limit in the person's setup, never in core, and a mark on one is read for the others. If they do not share, close this with the finding.

**How it is proved**: With two accounts declared as sharing a limit, a refusal on the first moves the Tendy past the second to the third card with no second refusal.

- 4 Dec, 09:53 (FD-R565): filed on his word from the questions left open after the picker and the fallback fix landed. Not begun; his to rule.
