ID: SPEND-10
Status: needs-info
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# Brian says go once; the station records a scoped grant every session acting under it can use

**Why**: Brian: "I dont like that me having to be extremely explicit is a blocker." A gated step accepts only Brian's words in the acting session's own transcript, so on 2026-10-21 mossy-koala asked him at 13:01 and 15:10 to paste a sentence into sage-yak's conversation. Agents spent turns negotiating with the gate: 95 approval mails and 47 denials, about $42.

**What**: One go from Brian mints a grant the station records, scoped to a subject and a class of action ("restack these six PRs", "push to this branch"). Any session acting on that subject checks the grant in station state, so a Lead on another station needs no fresh words. Standing grants cover routine classes until revoked. A denial names the missing scope, opens one needs-you item, and the agent rests instead of retrying or mailing around it.

**How**: Build on `grants.mint` and reviewed grants. The Lead fence reads a recorded grant as well as transcript words. Nothing becomes looser than Brian's own go; the grant carries his words and who pressed.

**Ref**: `docs/adr/2026-09-27-generic-session-grants.md`, `examples/stations/brian/lib/lead.ts:81`, `docs/adr/2026-10-09-permission-gate.md`

## Open question

Is the blocker mainly the exact-wording requirement, or being asked per step at all? The second makes standing grants the core of this ticket.

## Comments
