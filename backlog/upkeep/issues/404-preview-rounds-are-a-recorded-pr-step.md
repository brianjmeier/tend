# UPK-404 — A preview round is a step the PRs station records and tracks: starting one holds the merge, preview events wake it, and its pass is recorded at its head

ID: UPK-404
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-497 (report 214). Brian's PRs get a /preview test round before merge, but the round was a skill a Worker followed by hand. #4310 merged while its round was still running, waiting on Brian to send two test emails; the merge tore the preview down, so the patch never met real storage or mail. Nothing held the merge: `lib/merge-rules.ts` had a `preview` rule and `ruleMet` proof, but nothing set the rule when a round started and nothing tracked the round. Rounds also depended on Workers waking themselves (brisk-wolf on #4308 rested waiting for a status comment nothing delivered), and a /preview comment cancelled before it armed got no reply.

## What

The PRs station keeps one preview round per PR (`lib/pr-station/preview-rounds.ts`, state file `prs.json.previews.json`): the head it tests, who runs it, its deploy state (requested, deploying, live, failed, torn down, never armed), an open question to Brian, and its result. The row and desk show `Preview round: <state> at <head>`, "waiting on Brian" while a question is open, and "stale, passed at X; the head is Y" after a push.

- `actions.fixers.startPreview({ pr })` comments /preview, records the round at the lease's head, and adds the `preview` merge rule if absent (`mergeRules.require`), so merge and auto-merge wait for it as for any rule.
- Each pass reads the preview workflow's bot comments (`GitHubFacts.previewComments`, recognised by `preview-events.ts` from the `theo-preview-environment` status/live/teardown markers), moves the round and mails its runner once per change. A /preview with no reply in 10 minutes is commented again once, then the runner hears "never armed".
- `actions.fixers.previewAsk({ pr, question })` raises the question on the Lead's board (Brian's), ties it to the round, and mails his answer to the runner on the next pass.
- `actions.fixers.finishPreview({ pr, outcome, report, tested })` records the result at the round's head. A pass at the current head posts "How this PR was tested" (a table built from `tested`) and records the `preview` proof with that comment's link; any outcome then comments /preview down. Finishing twice is refused.
- Only the lease holder, the PR's self-reviewer, a Lead session or Brian may start, ask for or finish a round.
- The self-review brief says when a round is wanted (identity, uploads, registration, caching, checkpoints, fingerprints, email intake) and how to run it; the Fixers lead skill names the three actions; the `preview-test-round` skill (ai-sharing) points at them.

Tests: `lib/pr-station/preview-rounds.test.ts` (fake GitHub and clock): (a) startPreview sets the rule and a live round holds merge and auto-merge; (b) deploy and live comments move the round and mail the runner once, teardown moves it to torn down; (c) no reply in 10 minutes retries once, then "never armed"; (d) previewAsk raises a board ask, shows waiting on Brian, and delivers the answer; (e) a pass posts the tested comment once, records the proof at the head, comments /preview down, and the rule is met; (f) a push makes the pass stale and the rule unmet; (g) a stranger is refused, the Lead and Brian are not; (h) the self-review brief names startPreview and finishPreview.

## Comments

- Landed in the commit that carries this ticket (trailer `R-497 · UPK-404`).
- The round reads the workflow's PR comments only, not its check runs: every state the spec names (deploying, live, failed, torn down) appears as a comment, and the open-PR query already carries them, so no new GitHub call per pass.
