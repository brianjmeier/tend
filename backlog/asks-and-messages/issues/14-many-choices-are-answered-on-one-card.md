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
