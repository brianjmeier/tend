ID: ASK-14
Status: needs-triage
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
- A proposal ask holds no turn: `asks.waiting` leaves it out, so the Tendy keeps working while it waits.
- The person's clear drops every proposal on the card and tells the Tendy once which.
- An answer to a card whose choices changed since it was shown does nothing, says so, and the card is stated again. The card is stated again when a proposal is made or the card is answered, not on every roster change.
- The answer letter is how a Tendy learns the person's pick. Before, it was told nothing for names and deletions.
- Region proposals stay on the card's bar for now. Each applies only after the proposals waiting before it and previews in place, so a question on one card would lose both. Left for a follow-up.
- The kit part keeps the name Proposals, so stored boards still draw. It now shows only calls waiting for a machine's link.
- The test bench and the view fake draw no proposals ask. The contract tests check the records, and the daemon's socket tests check the card. The kit page draws one sample of the card.
- The card was checked in the browser on `bun run dev:kit`, not `bun run dev`. `dev` will not start without a daemon's socket, and the only daemon here is the installed one.
