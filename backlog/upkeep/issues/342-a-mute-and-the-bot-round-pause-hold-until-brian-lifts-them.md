# UPK-342 — A lead's mute and the bot-round pause hold across head moves until Brian lifts them

ID: UPK-342
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-473 (report 195). On #3733 the PRs lead muted the PR twice, and the fixer had already paused at 3 bot-only rounds. The fixer still pushed twice more (03467b4, ed8db0c) for findings only Codex raised. A mute on someone else's PR lasted only until its head moved. Muting left a running fixer running. An agent's words or the station's still reached a muted fixer, and words reached a paused one too. The bot-round pause was worked out each time from consecutive rounds, so a round for a person or a check lifted it. Any `send` cleared the count, and Dismiss covered one head only.

## What

- A mute holds at every head until Unmute, on every PR and whoever pressed it (`mute` stores `*`). Muting stops a running worker through the existing stop path.
- Each lane has `hears` rules. These rules must pass before the lane's worker is handed words that are not the person's own, by press or by say. Every PRs lane hears only while not muted, and the fix lane also only while not paused. An agent's or the station's words to a muted or paused PR are refused with that reason.
- The bot-round pause is kept as `paused` in `<state>.bot-rounds.json` (now version 2; version 1 files still load). Head moves and rounds for a person, a check or a mixed set do not lift it. While paused, a round leaves the waiting bot findings out of its assignment, and its brief says to leave them for Brian. Only Brian's Fix these clears the pause: one round, then the count starts over. Dismiss clears what waits, and a dismissal now survives head moves; later bot findings still wait. Words from another agent no longer reset the count.
- The lead hears of a pause once per pause (`told` is a flag reset by Fix these), not once per head.

## Comments

- Built test-first in `presses.test.ts` (the #3733 path, a mute on theirs surviving a head move) and `bot-rounds.test.ts` (a squash at the limit, rounds for a person or a check, an agent's words, a dismissal across heads, the pause surviving a restart, the lead told once). Commit: see `R-473 · UPK-342`.
