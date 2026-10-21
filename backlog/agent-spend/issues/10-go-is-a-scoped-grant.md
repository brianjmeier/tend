ID: SPEND-10
Status: needs-triage
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# Brian's go travels down the delegation, and Safety reads it there

**Why**: Brian named two blockers: "the exact wording and the fact that delegation is not something safety considers." Today a gated step accepts only Brian's words in the acting session's own transcript, and the permission checker judges each session alone. A Worker started on his go is therefore a stranger to Safety. On 2026-10-21 mossy-koala asked him at 13:01 and 15:10 to paste a sentence into sage-yak's conversation, and agents spent turns negotiating with the gate (95 approval mails, 47 denials, about $42).

**What**: One go from Brian mints a grant the station records, scoped to a subject and a class of action ("restack these six PRs", "push to this branch"). The grant follows the delegation: a session started under it, and that session's children, act with the same scope and no narrower or wider. Safety's checker is given the acting session's delegation chain and the grants on it, so it judges "Brian said go to this, through these delegations" rather than the session's own transcript alone. No step asks Brian for exact words. A denial names the missing scope and opens one needs-you item, and the agent rests instead of retrying or mailing around it.

**How**: Build on `grants.mint` and reviewed grants. The delegation record that SPEND-09 puts in station state is the chain. The Lead fence reads a recorded grant as well as transcript words, and the checker's input gains the chain. Nothing becomes looser than Brian's own go: the grant carries his words and who pressed.

**Ref**: `docs/adr/2026-09-27-generic-session-grants.md`, `docs/adr/2026-10-09-permission-gate.md`, `examples/stations/brian/lib/lead.ts:81`

## Comments
