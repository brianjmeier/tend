ID: AFTER-300
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: upkeep
Spec: [After the first install](../spec.md)

# A flow called onboard of the train replaces the prompt typed to each Tendy

**Why**: On 4 Dec the person typed one flow to the Gardeners of three project gardens on the devbox, then changed it twice the same morning, each change typed three times. Each Gardener turned his words into prose in four to six places: a letter to every Tendy under it, the text a timer mails back to it, a card typed onto its board, a memory file and the words kept at a compaction. Every change meant rewriting all of them, in each garden. The three gardens now run three different versions of the same flow, and none of them uses the train the pull request toolkit already has for more than a list of one.

## What exists

- The pull request toolkit (`toolkits/pr`) holds a train with members and edges (`pr.train`, `pr.trainAdd`, `pr.trainEdge` with "after" and "stacked", `pr.trainOff`), the setting that stacked pull requests stay drafts, the bot's asks (`pr.askBot`, `pr.resolveBot`, the nudge settings), `pr.ready`, `pr.requestReview`, `pr.dismiss`, `pr.merge`, merge rules and gates.
- Listeners, the board's graph and table, the step-back toolkit and a review loop in the person's own folder.

## What goes

The flow as prose: the letters that restate it, the timer that mails a checklist, the card typed by hand, the memory file, the kept words. A Tendy is handed the next step by the flow; it does not carry the flow.

## The flow, from his three messages

1. The pull requests of one piece of work are put on a train in their order, the bottom one based on main.
2. The pull request whose base is main is marked ready. The ones above it stay drafts.
3. The review bot reviews. The Tendy holding the pull request fixes or answers every finding.
4. If that review held a finding of medium weight or more, the Tendy asks the bot to review again and step 3 repeats, until a review holds only low findings and nits, or until the same kind of finding keeps coming back and the Tendy steps back.
5. With only low findings and nits fixed, the Tendy asks the bot to resolve its threads and requests the configured reviewers.
6. One approval by a person together with the bot's is enough. If another reviewer asked for changes, the Tendy makes them, dismisses that review with a note of what was fixed, and merges.
7. After the merge the rest of the stack is rebased, the next pull request's base becomes main, and the flow goes on from step 2.
8. At every step: a review comment that would change the design goes to the person before anything is changed. The board shows the train and the step each pull request is on, and stays true without anyone redrawing it.

## What the three Gardeners did with it (read on 4 Dec, on his word)

- **The train was not used.** One Gardener never called it and kept the order of ten pull requests as text inside a timer and a board card. One added a single pull request and took it off by hand after the merge. No one drew an edge, so nothing in Tend knew the stack.
- **The toolkit's own acts were not used.** Readying, asking the bot, requesting a reviewer, dismissing and merging were all written into letters as shell commands for the workers. A Gardener cannot read a pull request with the toolkit ("gardener does not pick pr.view"), so each read was a shell command too.
- **Listeners became timers that mail a checklist** (AFTER-301). One wakes its Gardener every 45 minutes whether or not anything changed, one every hour, one every five minutes; one mailed the same 3,000 characters twice, eight minutes apart, and each time the Gardener answered that nothing had changed.
- **The board was typed by hand.** The flow and each pull request's state were typed as a graph and a table, refused three times for a word too many in a cell, and were out of date between two timers.
- **A first name became a login by guess.** One Gardener wrote "I believe; check" beside the reviewer's login; another looked it up in the repository's collaborators.
- **A refused write was done through the shell** (AFTER-302): two Gardeners tried to keep the flow in a memory file, were refused, and wrote it with the shell.
- **A working Tendy was read as idle** (AFTER-303) and nudged twice.
- **What went well:** each Gardener passed his words on in quotes, asked him by a card when only he could decide, and one told every Tendy under it in one call.

**What**: A flow named "onboard of the train" that he starts on a garden's train by a press or by an agent's one tool call. Tend holds which step each pull request is on and hands the holding Tendy that step; nothing is restated in a letter. A change to the flow is made once and holds in every garden. The reviewers are configurable: one or several, picked from the repository's people, never typed. So are how many approvals by a person are enough, which bot's review counts, and at which weight of finding the bot is asked again.

**How**: A toolkit in the person's own folder, never core, built on the train that exists. The steps are the train's own facts read from GitHub (draft or ready, the bot's last review and its findings' weight, who is requested, who approved, who asked for changes), so the step is derived, not kept. The acts are the toolkit's existing ones. Settings per garden with one for all gardens behind them. The board's card is drawn from the train. Dismissing a review and merging are done on his work's pull requests, so the lane gets an independent review before it lands. Open, his to say: whether a Gardener or the holding Tendy merges; whether the bot's weights are read from its comment or judged by the Tendy; what happens to a pull request under a gate that asks for more approvals than the setting.

**How it is proved**: In the shed, Fern, Moss and Sorrel hold three stacked pull requests on one train. The flow is started once. The bottom one is readied; a bot review with a medium finding leads to a second ask, one with only nits to a resolve and a request to the two configured reviewers; one approval and the bot's lead to a dismissal of the other's request and a merge; the stack is rebased and the second pull request is readied. The board shows each step as it happens with no board call by any Tendy. The reviewers are changed in the setting and the next pull request asks the new ones.

- 4 Dec, 11:47 (FD-R567): filed on his word, a ticket only. Not begun.
- 4 Dec, 11:53 (FD-R568): his addition to the prompt, sent to all three Gardeners word for word, gives the flow its last steps. It asks the configured reviewer or reviewers for a review. It does not wait for every approval: one approval by a person together with the review bot's pass is enough. When another reviewer asked for changes, the Tendy makes those changes, dismisses that review and merges. So three things are settings beside the reviewers, never written into the flow: how many approvals by a person are enough (one), which bot's pass counts, and that an answered request for changes may be dismissed. Dismissing a review and merging are done on his work's pull requests, so the lane gets an independent review before it lands. The earlier steps of the prompt are still not read.
- 4 Dec, 11:59 (FD-R569): rewritten after reading, on his word, his three messages and what three Gardeners did with them. Still a ticket only.
- 4 Dec, 12:08: he asked whether the flow can be done with something on top of the train. The lead's reading of the toolkit, not yet run end to end: yes, no new flow engine. Already there: the train and its order (step 1), stacked pull requests staying drafts and Tend marking one ready once its rules hold (2), the bot asked at every new head (3), an `approvals: 1` merge rule with `pr.dismiss` (6), the after rule lifted and an edge's steps run when the first merges (7), the live card (8). Missing, each small: the bot is not asked again when its last review held only low findings, and is asked to resolve instead (4); a reviewers setting requested when the bot's round ends (5); a second way a train member merges, by itself once its rules hold, beside "waits for you" (6, his ruling, since it merges his work without him); the waits said on the card (AFTER-304); one call that puts a whole stack on the train with its edges and rules, and a Gardener able to use it. So this ticket is a preset on the train plus those pieces, not a toolkit of its own.
