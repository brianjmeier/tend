ID: PULL-08
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: pull-requests
Spec: [Pull requests](../spec.md)

# A preview round is read from the deploy bot, and holds the merge until it passes at the head

**Why**: His pull requests on Theo get a /preview test round before they merge. Before Gardens the PRs station kept one round per pull request (UPK-404, after #4310 merged while its round still ran and the merge tore the preview down). Starting a round commented /preview, recorded the head it tests and added the `preview` merge rule. Each look read the deploy bot's comments and moved the round (requested, deploying, live, failed, torn down, never armed), telling its runner once per change. A /preview with no reply in ten minutes was asked again once. Finishing a round at the current head posted "How this PR was tested", recorded the proof and commented /preview down; a push made a passed round stale. Gardens keeps only the `preview` merge rule, met by a Tendy's hand with `pr.ruleMet` (`toolkits/pr/rules.ts`). `backlog/gardens/rebuild.md` says R-497 and R-612 ("a Preview live comment reads as passed") are carried; the code does neither. Brian picked it back on 4 Dec from the review of what Gardens lost.

**What**:

- The pull-request toolkit can start a round, raise a question to the person tied to it, and finish it with an outcome and what was tested. Only the pull request's holder, the garden's head or the person may.
- A round's state is read from the deploy bot's comments at each look and told to its runner once per change. A /preview with no answer in ten minutes is asked again once, then the round is "never armed".
- A started round holds the merge and auto-merge as any merge rule does. A pass is recorded at its head, posts what was tested once, and tears the preview down. A push makes it stale and the rule unmet again. "Preview live" alone is never read as passed.
- The bot's name and its markers are a setting, not core: they are his repository's, not Tend's.

**How**: The old code is on `origin/backup/main-before-gardens`: `examples/stations/brian/lib/pr-station/preview-rounds.ts` and `preview-events.ts`, and UPK-404 on that ref. The bot's comments come with the facts `toolkits/github/facts.ts` already reads, so no new GitHub call per look.

**How it is proved**: With the pretend GitHub and a fake clock: a started round holds a merge; the bot's comments move the round and tell its runner once each; no reply in ten minutes asks again once, then reads "never armed"; a pass at the head posts once, meets the rule and comments /preview down; a push makes the pass stale.

**Ref**: The review of 4 Dec of what the station app did that Gardens lost, "next in line".
