# UPK-254 — PRs: a narrow resolveCodeRabbit action the lead holds, so a watch asks CodeRabbit to resolve on every push

ID: UPK-254
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-362 (report 145). Brian wants "@coderabbitai resolve" posted after every push to #3580 and #3997, and does not want the PRs lead to hold the general `comment`. The lead armed a `watchPrs` that acts with `actions.prs.comment`, and arming was refused: the lead holds none of `WRITE_ACTIONS` (`stations/prs/writes.ts`), only `LEAD_ACTIONS` (`stations/prs/lead.ts`), and a watch acts only through an action its owner may call. So a session still posted it by hand from a mail monitor.

## What

- `actions.prs.resolveCodeRabbit {pr, repo?}` posts exactly the issue comment `@coderabbitai resolve`; it has no body input and the schema refuses one. It posts through the same `gh api` issue-comment write as `comment`, with the reply path's retry and landed-check: a timed-out post that is on the PR is not posted again.
- Once per head: when a resolve ask on the PR is newer than the current head's push time from the store's read, it posts nothing and answers that CodeRabbit was already asked at that head. When the store has no push time for the head GitHub shows, it posts.
- It joins `WRITE_ACTIONS` (so Workers hold it with the other writes) and `LEAD_ACTIONS`; the lead still does not hold `comment`.
- The lead's watchPrs guidance shows `{name, prs: ["3580", "3997"], require: ["new-head"], then: {kind: "act", action: "actions.prs.resolveCodeRabbit", input: {}}}` and says the lead holds it for exactly this.

Tests:

- `stations/prs/writes.test.ts`: one post with body exactly `@coderabbitai resolve`; a body input is refused by the schema; again at the same head it posts nothing, after a new head it posts again; no push time posts; a timed-out post that landed is not repeated.
- `stations/prs/lead.test.ts`: `LEAD_ACTIONS` holds resolveCodeRabbit and not comment; the skill shows the new example.
- `stations/prs/lead-watch.test.ts`: the lead arms a new-head watch acting with resolveCodeRabbit against its real grants, and is refused one acting with comment.
- `lib/session-monitors.test.ts`: such a watch runs resolveCodeRabbit once per push.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
