ID: PULL-22
Status: needs-triage
Type: feature
Created: 2026-12-07
Project: pull-requests
Blocked by: PULL-03
Spec: [Pull requests](../spec.md)

# A pull request number shows where it stands, without opening GitHub

**Why**: Every pull request number Tend shows is plain text. To learn whether it is in the merge queue, whether a review was asked for again, or whether CodeRabbit is stuck, the person opens GitHub or asks a Tendy. Tend already reads every one of those facts (`PrFacts` in `toolkits/github/facts.ts`: `queuePosition`, `autoMerge`, `requestedReviewers`, each review's head, `checks` by app, `threads`, `mergeable`). It only never draws them.

**What**: Three views of one pull request, all chosen on 7 Dec from the prototype in [`../protos/pr-status.html`](../protos/pr-status.html), which opens on the chosen set:

1. **The chip (A · Words).** Wherever a number shows, in a Tendy's message, a Needs-you row or the train, it is drawn as a dot, the number, and the first thing it waits on in at most four words: "CodeRabbit stuck · yours", "in queue · 2nd", "Ana · re-requested", "conflict · Fixer rebasing". The dot says whose move it is: orange waits on the person, a teal pulse is Tend doing it, green moves by itself, red is broken, hollow waits on someone else.
2. **The card (B · Stages + history).** Pressing a chip opens a card: title, branch, head and age; a bar of draft, checks, reviews, queue, merged with the current stage marked; one line saying what it waits on and what Tend does next; glyph presses only where the person can act ("Ask CodeRabbit once more", "Merge without it"); then what happened, newest first (pushes, Tend's asks, requests made again, CI turning); the open threads and when it was read from GitHub, with a glyph to read again.
3. **The board region (B · Pipeline).** A Pull requests region with one column per stage, each pull request a small card carrying its chip's words and tone.

**How**:
- One source per pull request, `pr.status`, publishes the facts Tend already holds plus the ordered waits from PULL-03's one function. The chip, the card, the pipeline and the train's card all read it; none works out what a pull request waits on by itself.
- The chip is one kit part. The transcript's inline markdown (`apps/app/src/transcript/markdown-inline.tsx`) draws `#n` and pull request links as that part when the number resolves to a pull request in the garden's repository; one that does not resolve stays text.
- The card is an OpenUI description built from kit parts, so a Tendy can draw the same card on a board.
- The history is new. The pull request's record (`toolkits/pr/record.ts`) keeps only the latest ask to the bot (`nudged`), not what happened before. It gains a short list of what Tend did and saw (its asks, its requests made again, a new head, CI turning), written where those already happen and capped at the last 20, so drawing it costs no GitHub call.
- Reading follows PULL-09's one budget: drawing a chip never calls GitHub; opening a card may read the pull request once if its facts are older than a minute.
- In the pipeline, a pull request that waits on the person is spread across columns. Its orange chip carries that, and the region's heading counts them ("2 yours").

**Ruled** (7 Dec):
- CodeRabbit counts as stuck once Tend's three asks at this head are used up and it has not reviewed the head. No new setting.
- The pipeline replaces the `landable` list. Its "left alone" lines move into the pipeline's Waits on you row, and its "read as needing nothing" rows stay a column of their own.
- The watch look writes each held pull request's stand (stage, words, tone, whether it waits on the person) under its own key `stand:owner/repo#n`, next to `bot-asks:`. The pipeline, and later the chip, read only that, so drawing them never calls GitHub. The `pr:` record keeps main's fields, so a build of main still reads it.

**How it is proved**: On the bench with the fake GitHub, with the seven pull requests the prototype draws (in the queue, Tend asking the bot, the bot stuck with its asks used up, a review asked for again, a conflict a Fixer is rebasing, red CI, a draft): each chip says the prototype's words in a Tendy's message, a Needs-you row and the train; each card shows the same stage, line and history; after a push to the one the bot approved, its chip turns from "in queue" to "CodeRabbit · Tend asked" on the next read without anyone asking.
