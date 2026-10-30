# UPK-303 — Pull Requests asks Brian itself for the reviewers an agent requested, and tells the agent his answer

ID: UPK-303
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-419. The worker tawny-stork (THE-6124) called `actions.prs.requestReview({ pr: 4060, reviewers: ["REDDITARUN", "alanpog"] })`. The refusal told it to ask Brian with `sessions_ask` and said his answer would count. The worker asked exactly that, and Brian answered "Yes, REDDITARUN and alanpog". The retry got the same refusal. warm-toucan hit the same refusal on #4108 and #4109 (alanpog).

`writes.ts` `sourceOf` accepts only these: a press; `reviewerSourcesOf`, which holds the PRs ladder's answer and the reviewer rule; and a Safety "words" verdict. A Workers session's `sessions_ask` is invisible to the PRs station: `ctx.sessions` holds only the station's own sessions, `ActionCaller` carries no asks, and no catalogue verb reads another session's asks.

## What

The keeper chose to have the station ask Brian, not the agent. One mechanism remains: the station's own question.

- `stations/prs/reviewer-asks.ts` is new. When an agent's request has none of Brian's sources, Pull Requests asks him on its lead's board: "Request review from X, Y on #N?", with Yes and No. Its context names the requesting session. It asks once per repo, PR and login set; a repeat refusal joins the open question. The asks are saved beside the reviewer rule (`<state>.reviewer-asks.json`).
- Each pass reads Brian's answers through the lead asker. An answer the asker or an agent closed (`answeredElsewhere`) never counts.
- A Yes, or his words naming every login, records an "answer" source for that repo, PR and logins. Each requester gets one message: "Brian said yes to … on #N: call actions.prs.requestReview again." The retry goes through with source "Brian's answer “…”".
- These still refuse: a No, words naming fewer logins, or an answer naming another PR. Each requester gets one message quoting what Brian said, and the refusal repeats it.
- `lib/reviewer-requests.ts` holds the wording in one place: `reviewerQuestion`, `askBrianForReviewers`, `brianChoseReviewers`, `brianDeclinedReviewers`, and `choosesReviewers`, which judges his answer. No refusal or tool description mentions `sessions_ask` any more. The lib is one shared copy, symlinked into every station.
- With no lead to ask through, or when the ask fails, the refusal says so and points to Brian's own words, which Safety still reads.
- `write-actions.ts`: the `requestReview` description says the same.

## Comments

- Landed in the commit carrying `Upkeep: R-419 · UPK-303`. Size: reload (station code only).
