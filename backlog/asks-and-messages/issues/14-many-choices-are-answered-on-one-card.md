ID: ASK-14
Status: done
Landed: 0d9681abd2
Type: feature
Created: 2026-12-04
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

# Many choices are answered on one card: deletions, settings, board proposals

**Why**: Brian, 4 Dec: "The same style of \"grouping many questions\" should apply to many more things, like deleting garden proposals, settings proposal, and probably more." Remember the rule: everything I can do agents can do.

**What**: Whatever waits on the person's yes is drawn as the ask card: one question per choice, the options, words per option (ASK-13), one Send. Taken in: garden deletion proposals, settings proposals, name proposals, and region proposals while they remain.

**How**: Today each is its own part with its own presses, answered one at a time: `DeletionCard` and `NameCard` (`region-kinds/regions.tsx:194-224`, `parts/proposals/proposals.tsx:17-34`), region Keep/Drop on a card's bar (`card.tsx:125-138`), and the settings card (`apps/daemon/src/settings/change.ts:258-265`) with one press for the whole set. Subtract: each becomes an ask the daemon raises through `messages.ask`'s path, and the bespoke cards are deleted. An agent answering for the person stays out (only he answers).

**How it is proved**: Three deletion proposals and a settings change answered from one card, each with its own pick.

## Comments

2026-12-04, the build's leans (each taken, none changes what was asked):

- The records stay where they were: a name proposal and a deletion proposal on the roster, a settings set held under `settings-proposed/<tendy>` on the state doc. `apps/daemon/src/proposals` states them as one ask per proposer, keyed `proposals`, asked by `proposal`, one question per choice. The ask is a view of the records, so nothing keeps two copies.
- A settings set is one question, Change N settings or Drop, since it is written whole.
- A proposal ask holds no turn: its wait is `nothing`, so `asks.waiting` needs no check of its own (it was an assumption until 2026-12-05).
- The person's clear drops every proposal on the card and tells the Tendy once which.
- An answer to a card whose choices changed since it was shown does nothing, says so, and the card is stated again. The card is stated again when a proposal is made or the card is answered, not on every roster change.
- The answer letter is how a Tendy learns the person's pick. Before, it was told nothing for names and deletions.
- The kit part keeps the name Proposals, so stored boards still draw. It now shows only calls waiting for a machine's link.
- The test bench and the view fake draw no proposals ask. The contract tests check the records, and the daemon's socket tests check the card. The kit page draws one sample of the card.
- The card was checked in the browser on `bun run dev:kit`, not `bun run dev`. `dev` will not start without a daemon's socket, and the only daemon here is the installed one.

2026-12-04, after review:

- Held for Brian: region proposals. The What names them ("and region proposals while they remain") and the How names their Keep and Drop on a card's bar, and they are still on the bar. Taking them in is one more Source on the proposals card. What it costs:
  - Preview in place goes. Today a region someone proposes is drawn on the board as it would stand, with Keep and Drop on that card, so the person judges it where it lands. On the proposals card it is a sentence ("adds Weekly, and moves Notes down").
  - Order binds the answers. A proposal applies only after those waiting before it, so on one card a Keep on a later one with a Drop on an earlier one is refused, and the card would need to say so before Send.
  - Options: (a) take them in and lose preview; (b) take them in and keep the board's preview drawn while the card waits, the card's question naming the region; (c) leave them on the bar, since they are already answered where they show, and close this bullet. Lean: (b).
- Held for Brian: the words field on every option. Four yes or no choices draw eight full-width "Your words" fields, about doubling the card's height. ASK-13 asks for words under each option. Options: (a) a choice's words field shows once that choice is picked; (b) one words field per question; (c) leave it. Lean: (a), for every ask, since it keeps words per option.
- A proposal names what it does in its question: a deletion's reason and a settings set's lines (each setting, its new value and its value now) are the lines under the question, so nothing waits behind a tooltip.
- A card of many questions is titled by their count ("Four questions"), and each question stands under it. A question's first line is the title of a card of one question, and the rest of it stands under it.
- A proposals ask states no holds-up and no context: the card draws only its questions.
- When a proposer ends, each of its proposals is dropped, through the same decisions the person's clear takes, and nobody is told.
- When one decision is refused partway through an answer, the Tendy is told which were done before it, and the rest waits on the card.
- A restated card gets a new time to be answered by, through the same step a Tendy's revise takes.

2026-12-05, Brian's rulings on the two held questions:

- Region proposals join the proposals card, option (b): the board keeps drawing a proposed region as it would stand while the card waits, and the card's question names the region and the board ("Add “Weekly” to Shed reviews's board?"). The rule stays that a proposal applies only after the ones waiting before it, and the refusal says so.
- The words field stays under every option, always shown, as built (option c, chosen over showing it once a choice is picked).

2026-12-05, the build's leans on the region ruling (each taken, none changes what was asked):

- A region proposal is one more Source on the proposals card, read from the boards kept here: one question per proposal a Tendy made, in the board's order. A move names under its question the regions it pushes down.
- Keep and Drop leave a card's bar. The bar holds Comment, Copy and Delete; the card's "Proposed by … · …" line stays, so the board still says what waits.
- `boards.keep` and `boards.drop` stay as procedures: the card's answer calls the same Boards keep and drop, and a person's own `boards.propose` and the acceptance scenario still use them.
- Whatever changes a board's waiting proposals (a proposal made, Lock layout, Discard, a region deleted, a Keep or Drop) states again the card of each Tendy that proposed on it, so a locked board leaves no card behind.
- A Keep whose earlier proposal was dropped in the same answer is refused: "The change to “…” applies only after the proposals waiting before it, and one of those was dropped, so it went with it." A Drop of one that already went with it is done, so clearing or ending still drops everything.
- A Keep while another Tendy's earlier proposal still waits is refused in the board's own words ("applies only after the proposals waiting before it").
- The card was checked in the browser on `bun run dev:kit` (port 5203), whose sample card now carries a region question.

2026-12-05, after the second review (each taken, none changes what was asked):

- A proposals ask waits on `{ kind: "nothing" }`, a third wait beside blocks and assumption: it holds no turn, its answer letter asks the Tendy to redo nothing, and the card stands in the ordinary Needs you list with no "Went ahead on" heading.
- An answer letter for an ask Tend raised in someone's name (safety, reminder, proposal) leaves out "You changed this question": the card changed because proposals came and went, not because the Tendy changed it.
- A clear, or a proposer ending, goes on past a refused drop. The Tendy is told what was dropped and what was not (with why), and what was not waits on a card again; an ended proposer's refused drops are reported.
- Send answer says how many questions are left ("Send answer · 2 left") on a card of more than one question.
- One option column for the whole card, so every "Your words" field starts at the same x. A question's first line is ink and medium; the lines under it are muted meta; questions are parted by a solid hairline; the card's title is semibold.
- A settings change reads from old to new: "Automations: Off → On". A role's order of accounts reads "would try X, instead of Y" (or "where it cannot start now").
- The card was checked on `bun run dev:kit` at 1440 and 390: the words fields line up, and no "Went ahead on" line stands over it.

2026-12-05, after the look:

- A region question's yes is its own verb, as a deletion's and a settings set's are: Add / Drop, Move / Leave it, Remove / Keep. "Keep" no longer means opposite things on one card.
- The line under a region question says where the region stands on the board as drawn with every waiting proposal: "Under “Notes”." (the regions straight above it, sharing a column) or "At the top." It replaces "The board draws it as it would stand." A move says it too, above the regions it pushes down, since a move with none displaced would otherwise say nothing of where it lands.

2026-12-05, landed on main as 0d9681abd2:

- Subtracted: the bespoke name and deletion cards and their wire (`DeletionCard`, `NameCard`), the region Keep and Drop on a card's bar, and the settings card's single press for the whole set.
- Added: one proposals ask per proposer (`apps/daemon/src/proposals`), a view of the records where they already lived, with one question per deletion, name, settings set and region proposal, each with its own verb and words; it waits on `nothing`, so it holds no turn. One checked-write helper serves the person's settings set and a proposed one.
- Proved: `apps/daemon/src/compose.test.ts` answers three deletion proposals and a settings change from one card, each with its own pick; the kit page draws that card with a region question. On the rebased head check-types, check-deps and `bun run test` are green (13732 pass, 0 fail, 888 files). native/shell and the window's policy are untouched, so test:shell and test:seal did not apply.
