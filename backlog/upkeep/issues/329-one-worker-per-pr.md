# UPK-329 — One author Worker and one reviewer per PR

ID: UPK-329
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-449. The devbox (32 GB) froze three times on 1–2 Nov from concurrent test runs. The PRs roster held 2,044 Workers on 2 Nov, about 70 new a day since 7 Oct, with 76 live. The PRs station started a new Worker for most steps of a PR, and each one costs a fresh checkout, a dependency install and its own test runs. Brian chose one Worker per PR.

## What

- Every author lane wakes the PR's one author Worker with that round's brief: fix, verdict, followups, revise and rebase are all on the author side.
- A PR keeps one reviewer session. A new self-review round restarts it (a fresh conversation, nothing carried, nothing archived) and resets its own clone to the new head with a fetch and a forced checkout before the brief. The reviewer's clone is never the author's.
- The author Worker and the reviewer retire when the PR merges or closes. When a fixer goes quiet, Brian's Fix press or the question's "Start a fresh fixer" retires it and starts a new one.
- The desk names the PR's author Worker and reviewer, and each opens its conversation.
- Each Worker a lane starts anew logs one line with how many that PR has started that day: `[prs] started Worker <id> for #<pr>'s <lane>: <n> started for #<pr> on <day>`.

### Lanes that keep their own Worker

None of the author lanes needs a different program or model, so none keeps its own. Review and self-review are the reviewer side: they run on their own route and model, in their own clone, so a review stays independent of the author. The other lanes (requeue, nudge, rerequest, held-reply, cleanup) start no Worker.

### When a reviewer cannot start over

If the restart or the folder reset fails, or the reviewer's clone is not known, the station warns, retires that reviewer and starts a new one on a new clone. This is the one case a second reviewer starts, and it is the old behaviour.

### Workers started

| | Before | After |
|---|---|---|
| Roster, 2 Nov | 2,044 Workers, about 70 new a day, 76 live | not measured yet: read the `started Worker` lines once this has run for a few days |
| Test fixture: one PR with a fix round and two self-review rounds | 3 Workers started | 2 Workers started |

The fixture count leaves out the verdict and follow-ups rounds, which each started another Worker before and now wake the author: `one-worker.test.ts` proves those.

## Comments

Landed in the commit that carries this ticket (R-449 · UPK-329).
