ID: FG-13
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# A pick refused on its account is not asked again on every message

**Why**: The person picks an account that carries a limit; it is tried, as ruled, and refused. Every message after that is sent to the same account and refused again, one refusal he reads per message, while the hold already says when it is free. Proved by a run in the review.

**What**: After a pick has been refused once on its account, the Tendy holds there until the limit ends or he picks again. It never falls to another account, as ruled.

**How**: The pick's exemption from the mark lasts until its first refusal.

**How it is proved**: A marked account is picked and refused; three more messages cause no further refusal and are sent once when the limit ends.

- 4 Dec, 04:16 (FD-R564): filed from the second review of AFTER-289. Not begun.
- 4 Dec, 09:53 (FD-R565): his ruling asked again on his return; still needs-triage.
