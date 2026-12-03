# UPK-510 — Builders start by themselves, three at once, and land on main after review

ID: UPK-510
Status: done
Landed: f267e6bc33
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
- 3 Dec, 06:33 (FD-R520 to FD-R522): planned and ruled; the plan and the rulings are `upkeep-S5-PLAN.md` and `upkeep-S5-RULINGS.md` in the lead's side folder. What this ticket's text says and no longer holds: there is no `upkeep.landed` (the tool `upkeep.land` checks the approval and lands, and done is read from main); a spec written again after a hold goes to a fresh Builder, not the same one; the ticket is closed in a commit after the fix in the same push, as `docs/agents/landing.md` says; a fourth Builder is not refused by a tool, the listener starts none and the first waiting row says why. Built in two parts: first a Builder starts, is bounded and can hold, with the board's Being built rows and the press "Build it next"; then the hand-in, the Reviewer and the landing, which needs a general act of Tend that lands a commit on the default branch.
- 3 Dec, 08:49 (FD-R523, FD-R524): the first part is on main as 8089502e96. With Automations on, the keeper's listener starts a Builder on the next ready ticket while fewer than three tickets read being built; the desk shows the Builder on its card, a held or twice-tried ticket under Filed with why, and the press "Build it next" on ready cards. Upkeep keeps three facts (a start, a hold, his press) and no read writes one. What is true of this part alone: a Builder's work stops at its pushed branch, so **Automations stay off for Builders until the second part is on main**; with them on, a finished build is built a second time and then reads "Two Builders ended without landing it". This ticket stays open for the second part: the hand-in, the Reviewer and the landing.
- 3 Dec, 08:49: before the second part is briefed, to settle with him: `docs/agents/landing.md` tells a Builder to push to main itself with git after an isolated review, and FD-R521 and FD-R522 rule that a Builder reaches main only through `upkeep.land` and an act of Tend's. The two are put to him side by side; the document is changed to match whichever stands.
- 3 Dec, 08:52 (FD-R525): the second part is built as two pieces at once, joined by a third. One: a Builder hands its work in, a Reviewer started by the listener reads it cold, and the Builder is mailed the verdict (in his folder only). Two: the general act that lands a head on the default branch (AFTER-259). Then `upkeep.land` joins them, and `docs/agents/landing.md` is rewritten to name it in place of `git push origin HEAD:main`.
- 3 Dec, 14:40 (FD-R540): the hand-in and review piece is on main as a4c9854842, in his folder only (`tests/own/toolkits/upkeep/review.ts`). A Builder calls `upkeep.handIn` with its head; the keeper's listener starts a Reviewer that reads it cold, mails the Builder the verdict once and ends the Reviewer. What is approved is the patch byte for byte, so an approval survives a rebase only when the patch did not change; a rebase onto a main that changed lines inside the change's context is another patch and another round, which costs the Builder nothing. A Builder gets three verdicts asking for changes at most; after the third, Upkeep holds the ticket for the keeper at the look that sees it, whether or not the mail was taken. A Builder approved again and again is bounded by its eight hours. Read twice by an independent reviewer; under eight busy loops, ten rounds: 460 of 460. **Automations still stay off for Builders**: nothing lands an approved change until `upkeep.land` is on main, the piece that follows.
- 3 Dec, 16:20 (FD-R542): the last piece is on main as f267e6bc33, and the ticket is done. A Builder lands with `upkeep.land`, in his folder only (`tests/own/toolkits/upkeep/landing.ts`). It takes no input and checks the Builder's head, in order: it has one parent (a merge is refused: rebase); that parent is the change a Reviewer approved; the head changes only the ticket's file and `backlog/README.md`; the ticket reads `Status: done` with a `Landed:` line naming the fix. Then Tend's act lands it as a fast-forward. No fact is kept for a landing: done is read from main, and the look ends the Builder. `docs/agents/landing.md` names the tool for a Builder; the keeper still pushes its own backlog commits. Read by an independent reviewer, who landed an "ours" merge that dropped what main had gained; that is now refused, with its probe as a bench test. Known and left, both put to him: the closing commit may change `backlog/README.md` in any way; a commit the Builder makes while its own call runs lands unchecked (the tool is the way to main, not a gate, FD-R522). **Automations may go on for Builders once his shelf holds this toolkit and his build carries the act**; turning them on is his.
