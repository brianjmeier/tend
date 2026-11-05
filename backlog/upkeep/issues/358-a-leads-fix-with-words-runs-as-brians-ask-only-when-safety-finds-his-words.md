# UPK-358 — A lead's fix with words on a draft runs as Brian's ask only when Safety finds his words, and the lead hears how the round ended

ID: UPK-358
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

On 4 Nov the PRs lead (sage-yak) called `actions.prs.fix` on draft #4106 with
"work the unresolved review threads, reply on each, keep draft". The fixer
got the rebase-only draft brief, which says "Do not address review threads";
the lead's words came after that line. It only rebased, claimed a conflict
that did not exist, and 10 threads stayed unworked. Nobody told the lead, and
it was noticed 15 hours later (report R-483).

An agent's press with words was a plain press (`asks` needed
`authority === "user"`), so a draft stayed rebase-only. The rebase brief always
printed "GitHub reports CONFLICTING". Settling cleared the instruction, and
nothing mailed the calling session.

Brian decided that whether a lead's words count as his own ask is Safety's
call.

## What

- Safety keeps one table of Brian-said checks (`requestReview`, `fix`). An
  agent's `actions.prs.fix` with words and no lead policy is checked only
  after the rules or the reviewer allowed it, so the check can only add
  Brian's words to an allow, never turn a refusal into one. The claim is
  "Brian asked for this fix work on PR #<n>: <the words>". Safety asks the
  caller's reviewer, then the reviewers of the sessions the request came
  from (its parent, sessions the words name, senders of its mail; at most
  three) through `brianSaid.confirmFrom`. Found: `wordsVerdict(callsign,
  quote)`. Not found or unreadable: a plain allow.
- Pull Requests reads `checked` with `wordsSourceOf`. With Brian's words found,
  the press is `presses.ask`, and its `Said` keeps `brian: { quote, to }` and
  the caller's `sessionId`. A draft then gets the full fix brief. Otherwise it
  is a plain press, and a rebase-only draft's answer carries `rebaseOnly`,
  telling the lead to ask Brian for them with `sessions_ask`.
- `draftRebaseBrief` prints CONFLICTING only when `gh.hasConflicts`.
  Otherwise it says the branch is behind and needs a rebase without
  conflicts.
- When the pressed fix round settles, the caller gets one queued mail: the
  PR, how the round ended, the fixer's summary, and whether it was a full
  round or a rebase-only one that left its words undone. Nothing is sent once
  that session is gone.
- The spec said the caller's reviewer would ask the origin's reviewer through
  `askBrianSaid`. That action needs a held check, and a confirm question is
  not one. So Safety's code resolves the origin sessions and asks their
  reviewers itself, which is the same outcome with the routing decided in
  code.

## Comments

- Landed in the commit carrying `Upkeep: R-483 · UPK-358`.
- A follow-up removed the word-for-word shortcut from `confirmFrom`: an agent's words found in one of Brian's lines still go to that session's reviewer, so "do not …" around them is read.
