# UPK-546 — review-loop.look, pr.orphans and fixer.owed finish on long histories and stop once a pull request is closed

ID: UPK-546
Status: done
Landed: 5f39e4cbf8
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

On 0.1.78, `review-loop.look` and `pr.orphans` timed out, and `fixer.owed` timed out on a pull request with a large history. The timeouts kept coming back after the only pull request was left and closed. 0.1.78 carries UPK-524 (landed e2fdc796cc), so its fix missed these reads. Stalled work across gardens ranks P0.

## How it is proved

Each read is bounded within its tool budget on a long history and never turns a slow read into a false success, as UPK-524 required. A pull request that was left and closed leaves every listener's set, so no read of it recurs. Regressions with controlled answers: a long history for each of the three, and a closed, left pull request that is read no more.

## Reports

Devbox, 3 filings.

- 173 `ac117850ceea` (0.1.78)
- 174 `1422e3157a78` (0.1.78)
- 175 `600b7f1ee095` (0.1.78)

## Comments

14 December 2026. Nobody held this. Codex takes it after UPK-545.

14 December 2026, later. Triaged from the filings by Codex's lane, which holds UPK-541 to 546 as one lane.

14 December 2026. Landed in 5f39e4cbf8. `review-loop.look` reads only the head and its checks, and a slow look carries on with the next pull. `pr.orphans` works within a time budget and starts its next look where the last one stopped. `fixer.owed` drops a closed or merged pull request after telling its ending once, and a pull that is missing for now stays quiet and is retried. A step-back test was fixed to wait for both holds before answering them, with no production change. Proof: "a slow review look continues with the next pull instead of spending a minute on the first ones", "one stalled orphan yields to the next one on the following look", "a closed or merged pull request sends only its ending and leaves the owed listener" and "the next look cannot forget a held closure just because more than 200 pulls ended".
