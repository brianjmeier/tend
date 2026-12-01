ID: AFTER-107
Status: done
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A live board of columns that any garden can use

**Why**: 30 Nov, on the drawing of the Reviewers garden's board: "love this kanban board and we should make that component generic so we can use it here and on out projects!" Today a live list (`Listed`) has rows of a reference, a title, one word and one press, with no columns, tags or progress; a board with columns (`Board`, `Column`, `Piece`) is written by a Gardener, a turn per change.

**What**: One part of the kit that draws cards in named columns, read live from what a toolkit publishes, with no agent turn per change. A card carries a reference, a title, a line of small facts, tags in a few tones, a progress with its words, and at most one press. A column carries its name, its order and its count. A group the toolkit marks as waiting on the person is drawn as a band above the columns. Narrow, the columns stack. The cards come through the same publishing a list reads today, so one set of rows can be drawn either way. No word of reviews in it.

**How it is proved**: Two uses from the same part, on invented data: a review board and a project's work in three columns. Tests on what is drawn and what a press calls; both looked at wide and narrow, light and dark.

**Ref**: FD-R240. First user: the Reviewers garden (AFTER-106). Later: each project garden's pull requests.

## Comments

- 2026-11-30: built on brian/kit-columns. A published row now names its group, tags and progress, and the rows come with their groups (one may wait on the person); a new kit part Columns("region") draws them live as cards in columns with the waiting group as a band, beside Listed on the same rows. Proved on invented review cards and an invented project in three columns, wide and narrow, light and dark.

**Landed**: 30 Nov, replayed onto main without the first round's shots, whole suite green (FD-R297). Left for later, from the last review: nothing shows at 760 px that more columns lie to the right; the card's press copies another part where it should share it; an older daemon still refuses a newer machine's grouped listing.
