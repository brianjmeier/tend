ID: AFTER-304
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [After the first install](../spec.md)

# What a pull request waits on is said once, derived from its head

**Why**: On 4 Dec a Gardener's board said a pull request waited on two people's review. It did not: the head had moved, the review bot's review was dismissed and both people's reviews were at an older head. The words came from a Fixer's report, typed from memory. The person corrected it by hand and wrote two rules to five Fixers: a push after the bot approved starts the bot over, and reviews are asked for again after every push. The Fixers wrote both rules into their own listeners as shell commands. Tend already does both on its clock, and on that machine it had asked reviewers again on thirteen pull requests and the bot on five. Nobody could see that it does, so the same work is now done twice and the board still depends on what a Tendy remembers.

## What exists

- `toolkits/pr/nudge.ts`: the review bot is asked again at a new head, and `nudgeStop` already holds the reason it is not being asked.
- `toolkits/pr/asking.ts`: every person whose review is at an older head is requested again once the pull request is open, not a draft and its checks allow.
- `toolkits/pr/gates.ts`: an approval counts only at the head.
- `toolkits/pr/owes.ts`: what the holder owes; when nothing, it says only what does not wait ("no change request at the head, red CI, conflict, comment or thread waits on it").
- `toolkits/pr/train-graph.ts`: one chip for each pull request on the train's card, with no chip for the bot or for a review asked again.

## What goes

The sentence that names what does not wait, and every second place that works out by itself who a pull request waits on. No new mechanism, record, setting or post to GitHub: this only reads and says.

**What**: For a pull request at its head, Tend says what it waits on and what Tend will do about it by itself, the same way wherever it is read: to its holder, in the holder's report, and on the train's card. A review at an older head, by the bot or by a person, never counts. The card never says "needs approval" while the bot has not reviewed the head or a request is still to be made again.

**How**: One pure function over what the callers already hold, returning the waits in order: the bot has not reviewed this head (and whether Tend will ask, has asked, has used up its asks, or has no ask set); a person's review is at an older head (requested again, or Tend will request once checks allow, by the same predicate the clock uses); a requested person has not reviewed; then what the gates say. `owes` and the pull request's view say the first waits in a whole sentence that ends with what Tend does, as in "It waits on the review bot, which has not reviewed a1b2c3d: Tend asks it when the checks are green and the head is 15 minutes old, so do not ask it yourself." The train's chip gains the two waits, at most three words each. The tools that ask the bot and request a review say that Tend asks again by itself after a push. A draft of the builder's brief is in the lead's side folder (`waits-on-BRIEF.md`). Beside this, not in it: only one of the three gardens has the bot's comments set, so in the other two Tend never asks the bot; that is a setting of each garden.

**How it is proved**: On the bench with the fake GitHub: a pull request approved by the bot is pushed to; its holder reads that it waits on the bot at the new head and that Tend will ask; after the ask it reads that Tend asked; a person who asked for changes at the old head is read as to be requested again, then as requested and awaited; the train's card shows each in turn and never "needs approval" before them.

- 4 Dec, 12:05 (FD-R570): filed on his word as a ticket only. The lead had started a builder on it by mistake; it was stopped after two minutes with nothing changed, and its worktree and branch are gone.
