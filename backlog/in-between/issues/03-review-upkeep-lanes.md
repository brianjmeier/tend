ID: IB-03
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# Review upkeep is PRs lanes, not a session

**Why**: Since 23 Oct the herald also keeps Brian's PRs reviewable (brief "Change (Brian, 23 Oct ~18:00 UTC)" and the 25 Oct checks): request Tarun on every PR, re-request him after a push, comment `@coderabbitai resolve` when CodeRabbit is stuck, arm auto-merge on every ready PR. It does this from a monitor and a session, and mails the PRs Lead by name about stale branches, the agent-to-agent mail the 21 Oct budget lesson forbids.

**What**: Code lanes on the PRs station with no session, each once per head: a required reviewer is requested and re-requested after a push; a stuck review bot is asked to resolve; auto-merge is armed on every ready PR of Brian's on `main`. A PR behind main or in conflict shows on its row; nobody is mailed.

**How**: Lanes like `nudge` and `rerequest` (`prs/lanes.ts:396-436`, `needsWorker: false`). Auto-merge widens the `dropped` obligation (`prs/policy.ts:109`), which today only re-arms what Tend itself dropped. Required reviewers and the arm-on-ready switch are PRs settings (IB-Q4). The "stuck" test is the herald's: changes requested by the bot only, no unresolved threads.

**Ref**: dev-brian `/tmp/herald/check5.ts` (upkeep block), `brief-herald.md` (23 and 25 Oct sections); `examples/stations/brian/stations/prs/lanes.ts:396-436`, `policy.ts:109`

**Now**: The herald's upkeep half can be switched off.

**Toward Tendy**: Upkeep is code the PR scarf ships; no sprout is woken for it.

## Comments
