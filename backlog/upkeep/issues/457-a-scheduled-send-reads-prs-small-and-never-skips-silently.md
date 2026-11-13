# UPK-457 — A scheduled send reads its PRs small, re-checks a PR it cannot read, and never skips silently

ID: UPK-457
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-632 (report 302). A send scheduled for 23:00 on 12 Nov, about #4463 and #4465 with require open, not-draft, coderabbit-approved-at-head, went to "skipped" because both PRs read as "unread (GitHub command ran, but its result exceeds the request's 16 KiB limit.)". Both PRs passed every check. `liveSendChecks` asked `gh pr view` for every check field, including every review body and check run, whatever was required. `fire` treated `unread` as a failed check and skipped the send without mailing anyone.

## What

- `lib/scheduled-sends.ts` `sendCheckFieldsOf(require)` asks only for the fields the required checks need: state, isDraft, mergeable, statusCheckRollup, and headRefOid plus reviews.
- `lib/github-requests.ts` `prCheckJqOf(bot)` is the one `--jq` PRs answers on `gh pr view`. It keeps only the review bot's last non-COMMENTED review as `{author:{login}, state, commit:{oid}}`, and each check's latest run (as `latestByName` picks it) as `__typename`, `name`/`context`, `status`, `conclusion`, `state`. On #4463 and #4465 the full five-check read is about 5 KB; the reported three-check read is about 220 bytes. Any other `--jq`, including an injected bot login, is still refused. `sendCheckResultOf` is unchanged.
- A PR that reads `unread …` keeps the send scheduled and re-checks it on the next pass, counted in the record's `unreadTries`. After `UNREAD_TRIES` (3) the send is skipped with the read error as its reason. A record stored before the count existed decodes with 0.
- Every skip mails the scheduler, or the fallback session if it has gone. The mail names which PRs failed which checks or could not be read, and gives the `scheduleSend` call to reschedule it.
- Tests: `stations/workers/scheduled-send-actions.test.ts` (fields and `--jq` reduction run through jq, 40 reviews of 2 KiB each reduce to under 2 KiB; a bot review at an older commit still fails; a passing rerun is green and a running one is not), `lib/scheduled-sends.test.ts` (unread then read sends; three unread passes skip with one mail; an all-failed skip mails; a gone scheduler's skip mails the fallback; legacy decode), `lib/github-requests.test.ts` (the reduction is answered; `.`, a `$ENV` suffix, an injected login and `--jq` on `pr checks` are refused).

## Comments

- Landed in the commit that carries `Upkeep: R-632 · UPK-457`.
