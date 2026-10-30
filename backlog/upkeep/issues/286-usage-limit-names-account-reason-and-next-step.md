# UPK-286 — The usage-limit chip and Settings row name the account, the provider's reason and what Tend does next

ID: UPK-286
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-405 (report 237). On 2026-10-30 the devbox Claude Code hit "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your 5-hour limit resets 11:20am (UTC)". Tend showed only "five-hour limit reached · resets in 1h 9m" in the conversation and "Limit reached · free again …" in Settings; the provider's words were only a hover title. Nothing said which account hit it, what kind of limit it was, or what Tend did meanwhile.

`usageLimitWordsOf` (`packages/kit/src/usage-limit.tsx`) built words from `window` and `resetsAt` only, `exhaustedWordsOf` (`packages/renderer/src/shell/AccountSettings.tsx`) from window and until, and the ledger's `ExhaustionEntry` kept no reason. The Claude Code transport turned a `rate_limit` assistant frame into a note and no limit.

## What

- `packages/tend/src/limit-words.ts` derives a plain kind ("individual spend limit", "five-hour window", "weekly limit", "budget", "rate limit") and the provider's first clause, bounded at 120 characters.
- The Claude Code transport reads a `rate_limit` frame's text onto the turn's spent limit, whichever of it and the `rate_limit_event` comes first; Codex and Pi keep their provider's sentence as the reason.
- `UsageLimit` carries `kind`, `reason`, and, set by the host once it acts, `account` and `meanwhile` (held until the reset, or moved to the next agent). Only an already-spent limit gains these words, so holding and probing are unchanged.
- The exhaustion ledger keeps `kind` and `reason` through save and load; an older ledger without them loads. `AgentAccountRow.exhausted` sends them.
- Conversation chip: "work · individual spend limit · frees at 11:20", with the line "You've hit your individual spend limit · held until then" (or "moved to …") below it in visible text. Settings row: "individual spend limit · frees at 11:20 · You've hit your individual spend limit". Signed out words are unchanged. The next automatic try (R-404) is not on the row yet, so it is left out.

## Comments

- Landed in the commit whose trailer names R-405 · UPK-286.
