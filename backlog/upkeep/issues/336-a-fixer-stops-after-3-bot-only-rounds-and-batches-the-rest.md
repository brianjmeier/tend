# UPK-336 — A fixer stops after 3 rounds in a row that only answer review bots, and batches the rest for a person

ID: UPK-336
Status: done
Type: bug
Created: 2026-11-03
Project: upkeep

## Why

R-458 (report 183). On 3 Nov, between 01:24Z and 02:47Z, PR #3956 went from 1 commit to 8. Each fixer push drew new Codex P2 findings, and the fixer pushed again about every 12 minutes. The human reviewer had no stable commit, and the fixer went against a ruling that deliberately obfuscated bypasses get no change. Only a person's lead agent stopped it.

`fixLane` had no limit on rounds, `isNotGivenUp` counts failures rather than rounds, nothing recorded who a round's findings came from, and the PRs station had no ruling record: the #3956 ruling lived in a lead's words.

## What

- One bot test: `isBot` in `facts.ts`, a GitHub bot account by type or by a login ending `[bot]`. GraphQL names bots without the suffix, so both are read.
- A fix assignment owed only bot findings, with no press or instruction behind it, is marked `bot-only-round` when it starts. `botOnlyFixRounds` is `botRounds.count`, read from the ledger rather than a separate counter: finished marked rounds in a row, ended by any round not marked. The ledger already survives restarts and is what station rule 3 asks "already done" to come from.
- `PRS_BOT_ROUND_LIMIT`, default 3, one number for all review bots. `isBelowBotRoundLimit` keeps the fix lane from starting on bot-only findings at the limit. Human comments, CI failures and conflicts still start it. It is not skipped on press: only Brian's hand starts the count over, so another agent's press is refused at the limit.
- At the limit the row sits on Needs you: "Fixer paused after 3 bot-only rounds: N bot findings wait for you", with the findings batched on the desk (author, path:line, first line), and presses Fix these and Dismiss. The lead hears once per head. Nothing is posted to GitHub.
- Fix these, or any `fix` or `send` by Brian's hand, starts the count over and runs one more round, which does not count. Dismiss (`dismissFindings`) records those findings' ids at this head: they stop being owed, self-review can go on, and a new finding or a new head waits again.
- Standing rulings: no ruling record existed, so `setRulings` (lead verb, only on Brian's word or a lane's stated ruling) keeps a per-PR list. The row shows it and `fixBrief` lists it under "A bot finding one of these covers gets a reply citing it, and no code." Rulings are never inferred from comments.
- What people said lives in `prs.json.bot-rounds.json`, beside the ladder's file, so `prs.json` keeps its version.

Decision for the keeper: an agent's press below the limit does not count as bot-only and so ends the run, because the ledger records a press but not whose. It cannot pass the limit. The ladder's start-fixer is the same case; a paused PR reads as asking, so the ladder does not climb it.

Tests: `stations/prs/bot-rounds.test.ts`.

## Comments

Landed with the commit carrying `R-458 · UPK-336`.
