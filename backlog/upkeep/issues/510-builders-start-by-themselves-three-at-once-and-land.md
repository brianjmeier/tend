# UPK-510 — Builders start by themselves, three at once, and land on main after review

ID: UPK-510
Status: ready-for-agent
Type: feature
Created: 2026-12-02
Project: upkeep
Blocked by: UPK-509, UPK-513

## Why

FD-R130, his words: "Yes, it lands" and "Installs yours, three Builders". In the old Upkeep a written spec was the start signal: nobody pressed Go ahead and nobody tended a queue.

## What

With Automations on in the Upkeep garden a listener starts a Builder on the first ready ticket while fewer than three build; a fourth is refused in words by the toolkit. The Builder's brief is made by code from the ticket file. It holds `upkeep.hold` (a reason the keeper can act on) and `upkeep.landed` (refused, naming why, unless main holds the commit and the ticket reads done with its `Landed:` line). A Reviewer reads it before it lands; the ticket is closed in the same commit as the fix.

## How it is proved

On the bench: a ready ticket gets a Builder within a minute; a fourth is refused; `landed` with a commit main lacks is refused; a hold goes back to the keeper and the spec written again goes to the same Builder.

## Ref

`design.md` sections 2, 5 and slice S5. Not checked by the design: whether a Builder can be handed a tool from his folder; the review loop end to end with no pull request.

## Comments

- 2 Dec, 22:16 (FD-R503): a gate, not a note. 218 tickets read as ready and many are 60 to 85 days old and about the retired app. No Builder starts oldest first on them: before Automations go on in Upkeep, the keeper has passed over everything under Ready, and the old projects are closed or filed again.
- 3 Dec, 04:31 (FD-R517): this slice also brings the person's press "Build it next" (a tool only the person calls, and the row's words for a ticket made first) and the state of a ticket a Builder holds. Both were built and then taken out of the keeper slice, since without a Builder nothing a person can do reaches them. The kit draws a line "Runs <tool> with {…}" under every press (`packages/view/src/press.ts`): settle with pictures whether a board row may carry it.
