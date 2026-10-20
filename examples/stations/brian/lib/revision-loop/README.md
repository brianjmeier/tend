# Revision loop

A station asks a producer for work, a fresh reviewer judges it each round, and
the producer revises until the reviewer approves or three rounds have run.
Pull requests (self-review) and Backlog (spec review) share this module; each
keeps its own landing, routing and briefs.

- **rounds.ts** - `roundsIn` counts a round per assignment credited, `isApprovedIn` reads the last credit, `isRoundOwed` is the one rule for another round; `MAX_ROUNDS` is three.
- **stage.ts** - `stageOf` is one rules-engine table: asking, reviewing, out-of-rounds, revising, approved, waiting. First match wins.
- **words.ts** - the headline for each stage over `{subject, review}` nouns, and the brief text both stations say the same way: `earlierRoundWords`, `needsChangesLine`, `reviseOrAsk`. PRs strings are pinned by its tests.

A new loop gives `LoopNouns`, the facts `stageOf` reads, and its own landing.
