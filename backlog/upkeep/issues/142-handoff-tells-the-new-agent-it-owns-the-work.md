# UPK-142 — The usage-limit handoff tells the new agent it owns the work, not that it fills in until the old one returns

ID: UPK-142
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-224 (report 102). Claude Code hit its weekly limit and Tend moved the herald Worker to Pi. The handoff told Pi it was "taking over this conversation from Claude Code · opus, which hit its seven-day usage limit until 2026-10-29", and that "Tend moves you back to Claude Code · opus when its limit resets." So Pi planned around Claude Code coming back and offered Brian "pause the timer and Claude Code re-arms it when it's back". Brian: we use Claude Code when it is available and never depend on it. The return words ("X is back; you are on it again", "You are X again") taught the same back-and-forth.

## What

- `packages/tend/src/handoff.ts`: `takeoverLineOf` now says "The conversation moved to you, <target>, from <source> because <source> hit its <window> usage limit." It drops the "until <reset>" framing. `takeoverMessageOf` adds "You own this work now: carry it through, and never plan around, defer to or wait for another program." and drops "Tend moves you back …". `returnMessageOf` says "The conversation moved to you, <target>; carry on where it left off. Start any background work you still need: what started on <source> ended with it."
- `apps/daemon/src/conversations/conversation-handoff.ts`: `returnWordsOf` says "The conversation moved to you, <program>; carry on where it left off."
- The move back at the reset is unchanged. Brian still sees it in the lane notes ("… limit has reset; switched to …").
- Tests: `handoff.test.ts` asserts the ownership sentence and that "moves you back", "until" and "taking over … from" are gone, and that the return message has no "is back" or "again". `conversation-handoff.test.ts` asserts the same for `returnWordsOf`. The text assertions in `conversation-host-usage-limit.test.ts` follow the new wording; its move-back behaviour checks are untouched.

## Comments

- Landed in the commit that adds this ticket (fix(handoff): …). Size: install.
