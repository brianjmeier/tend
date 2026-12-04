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

## A use case to fix: early reviews in the Filter Modal garden (4 Dec)

He asked its Gardener: "Even though 4750 and 4778 depend on others, undraft them, point them to main and get reviews while keeping automerge off. Then we will rebase and get new reviews, but if there are bugs now we will gain time." Later, in the same chat: "when coderabbit is rate limited, we should just resolve".

What happened:

- **The train could not hold "review now, merge in order".** An "after" edge is kept as a merge rule on the pull request above it, and a merge rule that is not met keeps a pull request a draft: `pr.ready` is refused, and Tend says it "neither merges nor leaves draft" (`toolkits/pr/rules.ts`, `toolkits/pr/landing.ts`). So #4750 could not leave draft while it was to merge after #4751. The Gardener took the edges #4751 → #4750 and #4750 → #4778 off the train to let both be reviewed. Nothing in Tend now holds the merge order; it rests on two Fixers' promise not to merge early.
- **A Fixer asked for the reviewers with `gh`, not `pr.requestReview`.** This is the same gap as "the toolkit's own acts were not used" above.
- **The bot was asked by hand and refused while checks ran.** After the retarget, `pr.askBot` was refused because the checks were running at the new head. The Fixer has to remember to ask again once they are green.
- **His new rule went out as prose again.** The Gardener sent "when CodeRabbit is rate limited, resolve and request the reviewers" to four Fixers in his words. It also wrote the rule into the flow card on the board and into its own plan-check listener. That makes three copies of one rule, which is the spread this ticket removes.
- **What went well:** the Gardener passed his words on in quotes. It told him plainly that it had taken the edges off and what that meant. It also told him that #4778's diff on main would show #4750's commits until #4750 merges.

What the flow must do for this case, each for him to rule before it goes into the table above:

1. **An early-review mode on a train member.** A pull request that waits on another may leave draft, be based on main and be reviewed, with auto-merge off. The after edge still holds its merge, so the order is kept by Tend, not by a promise. Once the one below merges, the flow rebases it and asks again for the bot's review and for every review given at an older head (steps 3 to 5 at the new head).
2. **A rate-limited bot ends the bot's round.** When the bot answers that it is rate limited, the flow asks it to resolve its threads and requests the configured reviewers, the same as a round that left only low findings and nits (step 5). This is a setting beside the bot's name, not a line in a letter.
3. **The bot is asked when the checks go green.** It is never left to the Tendy to remember after a refused `pr.askBot`.

**What**: A flow named "onboard of the train" that he starts on a garden's train by a press or by an agent's one tool call. Tend holds which step each pull request is on and hands the holding Tendy that step; nothing is restated in a letter. A change to the flow is made once and holds in every garden. The reviewers are configurable: one or several, picked from the repository's people, never typed. So are how many approvals by a person are enough, which bot's review counts, and at which weight of finding the bot is asked again.

## Direction: a preset on the train, not a flow engine of its own

Ruled by him on 4 Dec as the direction to build in, with every line below to be tested and validated when it is built. It rests on a reading of the pull request toolkit's code and of one garden's records, not on a run from end to end.

| Step of the flow | On the train today | To build |
| --- | --- | --- |
| 1. Pull requests on a train in their order | Members, with "stacked" and "after" edges | Nothing |
| 2. The bottom one is marked ready, the rest stay drafts | A setting keeps stacked pull requests drafts; Tend marks one ready once its rules hold | Nothing |
| 3. The bot reviews, the Tendy fixes | The fix is a push, and the bot is asked at every new head | Nothing |
| 4. Medium or more: ask again. Only low and nits: resolve | Findings carry a weight; the bot is asked at every new head whatever the last review held | The bot is not asked again when its last review held only low findings, and is asked to resolve instead |
| 5. The configured reviewers are requested | Only people who already reviewed are requested again | A reviewers setting, requested when the bot's round ends |
| 6. One approval and the bot's is enough; fix, dismiss, merge | An `approvals: 1` merge rule and `pr.dismiss`; a train member only "waits for you" to merge | A second way a member merges: by itself once its rules hold. His ruling for each garden, since it merges his work without him |
| 7. After the merge the stack is rebased and the next one goes | The after rule is lifted and the edge's kept steps run when the first merges; the holder then owes a rebase | Nothing |
| 8. The board stays true | The train's card, drawn by Tend | The waits on the card (AFTER-304) |

The name "onboard of the train" is then one call: it puts a whole stack on the train with its edges and its rules. A Gardener must be able to make that call and to read the pull requests on its train, which it cannot fully today (AFTER-301).

**How**: The five pieces of the table's last column, each in the pull request toolkit where its neighbour already lives, and the preset in the person's own folder: his reviewers, his bot, his count of approvals and his choice of who merges are settings, never core. The step each pull request is on is derived from GitHub at its head, not kept. Dismissing a review and merging are done on his work's pull requests, so the lane gets an independent review before it lands. Open, his to say: whether the bot's weights are read from its comment or judged by the Tendy; what happens to a pull request under a gate that asks for more approvals than the setting.

## To be tested and validated when it is built

Each is a claim of the table that was read, not run. A claim that fails changes the direction for its step only.

1. Tend marks the bottom pull request ready by itself once its rules hold, and a stacked one stays a draft until its base is main.
2. A push after the bot approved makes Tend ask the bot again at the new head, with no call by any Tendy.
3. A person whose review is at an older head is requested again by Tend after a push, once the checks allow.
4. An `approvals: 1` rule is met by one person's approval at the head while another person's request for changes stands, once that request is dismissed; and it is not met by an approval at an older head.
5. An edge's kept steps run when the first pull request merges, once and only once, and the after rule is lifted.
6. The holder of the next pull request is told it owes a rebase when its base moved, and its base becomes main.
7. The train's card follows each of these with no board call by any Tendy.
8. On the devbox, in one garden first: the whole flow on a real stack of two, watched by him, before any garden merges by itself.
9. A pull request with an after edge in early review leaves draft and is reviewed, auto-merge stays off, and `pr.merge` is refused until the one below has merged. After that merge it is rebased, and the bot and the earlier reviewers are asked again at the new head.
10. A bot answer that says it is rate limited leads to one resolve and one request to the configured reviewers, with no letter to any Tendy.

**How it is proved**: In the shed, Fern, Moss and Sorrel hold three stacked pull requests on one train. The flow is started once. The bottom one is readied; a bot review with a medium finding leads to a second ask, one with only nits to a resolve and a request to the two configured reviewers; one approval and the bot's lead to a dismissal of the other's request and a merge; the stack is rebased and the second pull request is readied. The board shows each step as it happens with no board call by any Tendy. The reviewers are changed in the setting and the next pull request asks the new ones.

- 4 Dec, 11:47 (FD-R567): filed on his word, a ticket only. Not begun.
- 4 Dec, 11:53 (FD-R568): his addition to the prompt, sent to all three Gardeners word for word, gives the flow its last steps. It asks the configured reviewer or reviewers for a review. It does not wait for every approval: one approval by a person together with the review bot's pass is enough. When another reviewer asked for changes, the Tendy makes those changes, dismisses that review and merges. So three things are settings beside the reviewers, never written into the flow: how many approvals by a person are enough (one), which bot's pass counts, and that an answered request for changes may be dismissed. Dismissing a review and merging are done on his work's pull requests, so the lane gets an independent review before it lands. The earlier steps of the prompt are still not read.
- 4 Dec, 11:59 (FD-R569): rewritten after reading, on his word, his three messages and what three Gardeners did with them. Still a ticket only.
- 4 Dec, 12:09 (FD-R571): the direction is written into the ticket on his word: a preset on the train and five pieces, each claim to be tested and validated when it is built.
- 4 Dec, 13:04: on his word, the Filter Modal garden's chat added as a use case to fix (early reviews on a stack, a rate-limited bot). The three points under it are for him to rule. Still a ticket only.
