# UPK-186 — An agent can request the reviewer Brian named in its own conversation, checked by its Safety reviewer against his words

ID: UPK-186
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-279 (report 115). Brian told gilded-egret "remember that all packs are to be reviewed by tarun". `actions.prs.requestReview({pr:3580, reviewers:['REDDITARUN']})` was refused: "Brian chooses reviewers: request one through the ladder's question or his reviewer rule." His words in the agent's own conversation did not count, so he had to repeat himself to the PRs lead or press it himself, against his rule that anything he can do in the UI an agent can do. `prs/writes.ts` accepted only a ladder answer or his reviewer rule, before any checker saw Brian's words. Brian chose "checked against my words" (ask:a48f82ed).

## What

- Safety (`safety/station.ts`): before an agent's `actions.prs.requestReview` runs, and unless a deny rule refuses it, Safety asks the calling session's own reviewer, through the same `brian-said` question `askBrianSaid` uses (`confirm`), whether Brian named those reviewers for that PR or a set that clearly holds it. The quote must be Brian's own typed words there; mail, another agent's paraphrase or a goal the review would serve do not count. Found, the allow reads `Brian, in words to <callsign>: “…”`; not found, the call goes on and Pull Requests decides.
- Pull Requests (`prs/writes.ts`): an agent's request goes through on a ladder answer, a reviewer rule, or that words verdict in `ctx.checked`, and answers `source: "Brian, in words to gilded-egret: “…”"`. Otherwise it is refused with `Brian chooses reviewers. Ask Brian with sessions_ask: "Request review from X on #N?"; his answer counts as his choice.`
- The reason format, the claim and the refusal live in `lib/reviewer-requests.ts`, shared by both stations. The station still never requests a reviewer by itself, and Safety's block on hand-made `gh`/API reviewer requests stays.
- Docs: the `requestReview` description, `prs/README.md` and `safety/README.md` "Reviewers"; the PRs lead's rule names his words too.

Tests: `safety/brian-said.test.ts` (his words allow with the source; no words, another session's mail, a quote not his carry none), `prs/writes.test.ts` (words verdict requests and records the source; a lookalike reason and no source are refused with the sessions_ask route; ladder answers and rules unchanged), `prs/talk-back.test.ts`, `prs/ladder.test.ts` (never requests by itself).

## Comments

- Landed in the commit carrying `R-279 · UPK-186`.
