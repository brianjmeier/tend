# UPK-446 — Agents may request reviewers on their own: requestReview goes through for any login, with no check

ID: UPK-446
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-614 (report 292). On #4337, Fixers refused zesty-eagle's `actions.fixers.requestReview` for alanpog and domkm five times, even after Brian's typed yes and a saved decision, so the Worker went around it with pr-tools. Brian: "requesting reviewers is not something critical that safety should be so annoying about, is a safe and easy to undo command". Asked how much agents may request on their own (12 Nov), he chose: any reviewer, no check.

Requesting reviewers was gated in four places: `sourceOf` in `lib/pr-station/writes.ts` asked Brian and refused without a source of his; Safety ran a decides-words check on `actions.fixers.requestReview`; Safety refused shell and tool reviewer requests with "Brian chooses reviewers"; and the briefs said never.

## What

- `requestReview` goes through for any login or team. Its source is Brian's press, answer, rule, words or saved decision when one names those reviewers, else `requested by <callsign>`. Every request is recorded in Fixers' write feed with the causing session.
- Fixers' ask-Brian-for-reviewers path is gone: `reviewer-asks.ts`, `reviewer-answers.ts`, the people lookup and its file, the tick step that read his answers. The ladder's own "Request review from …" answer stays.
- Safety: the requestReview words check is gone, so it is an ordinary tend call the rules decide. A PR station session's reviewer request by hand (`gh pr edit --add-reviewer`, `gh api … requested_reviewers`, a GitHub tool) is still refused, now with "Request reviewers with actions.fixers.requestReview, so the request is recorded."
- Briefs: `NEVER_REQUEST_REVIEWERS`, `LEAD_NEVER_REQUESTS_REVIEWERS` and `NO_REVIEWERS_LINE` become one `REQUEST_REVIEWERS_LINE`: "Request reviewers with actions.fixers.requestReview when a PR is ready for them; the reviewer rule and saved decisions name the usual reviewers." It names no person, since worker briefs never name Brian. A fix instruction asking for a reviewer reaches the fixer as written.

Tests: `lib/pr-station/writes.test.ts` (an agent's request for logins Brian never named posts to `requested_reviewers`, answers "requested by tawny-stork" and is fed), `stations/safety/tend.station.test.ts` (requestReview allowed by the rules with no reviewer question; `gh pr edit --add-reviewer` refused with the new reason), `lib/pr-station/briefs.test.ts` (no brief says "Never request reviewers").

## Comments

- Size: reload. Landed in the commit carrying this ticket.
