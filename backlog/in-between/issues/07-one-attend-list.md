ID: IB-07
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# One Attend list across stations, each row opening the conversation

**Why**: What needs Brian is scattered: each station ranks its own inbox (`lib/inbox.ts:41`) and the sidebar shows a count per station (`packages/renderer/src/shell/sidebar-model.ts:477`). On 21 Oct Brian asked for the Lead to become "closer to an inbox manager, an attention manager. Way simpler". On 22 Oct his words reached sessions as relays "From Brian (via sandy-bear)".

**What**: One list at the top of the sidebar (IB-Q6): every open ask that waits, every station row in `needs`, every `needs` notice. Code ranks it: asks that block a session, oldest first; then needs rows, oldest first; then notices. Pressing a row opens that session's conversation (or the PR or board shape it names). No model on the path.

**How**: A navigation row has a state but no time (`packages/protocol/src/presentation.ts:30-44`); a row in `needs` also carries `since`, required in that state. Workers already computes it (`workers/view-model-rows.ts:392-401`); PRs and Backlog publish theirs. Asks come from core (`packages/tend/src/handle.ts:1749`), notices from `presentation.ts:153-163`. The shell reads only life state, since and asks, which are Tend's own concepts, so no workflow meaning enters core. Build as a fixture view first.

**Ref**: `backlog/agent-spend/issues/`; Tendy page, "Evidence: 22 October"; `examples/stations/brian/lib/inbox.ts`; TP-01, TP-02

**Now**: One place to look, and every row is a door to the real conversation.

**Toward Tendy**: This is Tendy's Attend region without the skin.

## Comments
