ID: FRAME-43
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: kit-frame
Spec: [The app drawn from the kit](../spec.md)

# What the look at 0.1.23 in the real app found

**Why**: 30 Nov, the install test of 0.1.23 on his Mac and dev-brian (FD-R291) passed, and the look at the real window found seven small things no page test shows. None stands in the way of his sign-ins or of Home's move.

**What**:

1. After a send, the talk does not follow to the new message: the sent line and its answer land below the fold and the view stays where it was (seen once, in a garden's bubble with an older conversation above).
2. A Models map leaves an empty band, about a card tall, between "Applies to" and its first card.
3. Health lists a recovery under "What went wrong" ("Tend reads the files dev-brian gives again."), and names the machine twice ("the machine you sit at" beside "this machine").
4. Settings, Machines heads the person's machine "This machine" where every other surface says "the machine you sit at".
5. A card and a Models map show a model by a raw id beside its name ("Opus · claude-opus-5-5[1m]").
6. While dev-brian replaced its build, its row read "last heard 12h ago", a minute after it was in reach; it reads as a machine lost for half a day.
7. After Refresh to install the window comes back smaller than it was and behind the app in front.

**How it is proved**: A test per point at the surface it names; for 1, a conversation longer than the bubble where a send leaves the last line in view; for 7, the window's size and place kept across the restart.

**Ref**: FD-R291. `apps/app/src/settings/` (Machines, fallbacks), the Health page, the talk bubble's scroll, `native/shell` for the window's size.

## Joined from AFTER-148: What the kit samples leave

**Why**: 30 Nov (FD-R299): the code review and the design look of the kit-samples batch left these as "may wait".

**What**:

- Raw ids show on the kit page: in Need's and Tie's own "not here" lines and in a path in a Proposals sample.
- Sketch's line "The drawing is not shown here yet." carries no mark, so the guard on samples counts it as content. The guard cannot see an unmarked stub line.
- The kit page maps part names to gardens by name, with a default for the rest.
- The kit page's hand-written page book overrides the window's; the dev entry still builds a second one that is never read there.
- At 380 px the Asks sample can slide sideways by 6 px, and Listed, Regions and Tie lose a few pixels at the edge of their box.
- Regions collapses to one letter per line in its narrow copy (older than this batch).
- The cap on a sample's height has no test (see TEST-08).

**How**: Each is small and in the kit page or one part's own line; take them with the next pass on the kit page.

## Joined from AFTER-149: What the small-fixes batch leaves

**Why**: 30 Nov (FD-R300): the code review and the design look of the small-fixes batch (AFTER-31, AFTER-32, UPK-505) left these as "may wait".

**What**:

- A Tendy that is gone is named three ways ("a Tendy no longer listed", "a Tendy", "a Tendy no longer here") by three lookups; the fallback in the compose root has no test. One owner of "the name of a Tendy, or the words for one that is gone".
- The kept-call sentences still show a kept address with its raw id.
- Four other reports of a hook that runs when a Tendy ends, and the far machine's refusal text, still carry raw ids.
- On a phone the line that leads to an ask never shows; its 44 px height rests on a test of a class name. The line names the question and not where it goes. Talk keeps a search of the page as a fallback to find the ask.
- Ages read "10m" on one card and "Silent 18 min" on the next.
- The corner notice's height is proved by shots, not by a test; nothing on a phone shows that a long question scrolls but the line cut at its edge.
- No test covers the tunnels line in Health when only some ports fail to close.

**How**: The first three are one pass over the words a person reads about a Tendy that has ended. The rest go with the next pass on asks in Talk.

## Joined from AFTER-151: What the touch-sizes batch leaves

**Why**: 30 Nov (FD-R301): the design look of the touch-sizes batch left these as "may wait".

**What**:

- The folder picker's title is cut with dots at 380 px ("The repository this garden's Tendies ..."), with no way to read the rest. It was so before the batch.
- Jump's rows are 36 px tall on a phone, and their descriptions are cut. Jump is the press used most on a phone.
- The narrow Combobox hint drops half its meaning ("Jump to a garden, or do something" becomes "Jump to a garden"), and a long name with no comma gets "Search", which nobody wrote.
- "Linear API key" leaves "key" alone on a line at 380 px.
- A card that lies wholly under the bubble at half draws no bar, so a selected card there shows no Comment press until it is brought into the open part. Right as built; say so if a covered card should bring itself into view when selected.

**How**: The first four are words and sizes in one file each. The last is a choice about the canvas, not a defect.

## Joined from AFTER-155: What the Reviewers look found in the kit

**Why**: 1 Dec (FD-R304): the design look of PULL-12 measured these on the kit's own parts. Each shows on every toolkit's board, not only this one.

**What**:

- On a phone a Tendy's drawing is scaled to fit (43 % at 390), so its text is about 6 px and a press on it 19 px tall. A card-shaped drawing should be drawn at the column's width.
- A row's confirm is always drawn as danger: the confirming press in red and Cancel focused, also for "Start its review" or "Approve it". A toolkit should be able to say a confirm is not destructive.
- A press on a drawing that opens a field labels it with the tool's input name in a code face, cuts its hint, makes it one line, and shows "Fill in …" in red before anything is typed. The label should be the field's description, the field as wide as the card and multi-line, the refusal only after a send.
- A row that opens a Tendy loses its number to the opening glyph, so held and being-read cards cannot be named by their pull request number.
- A cleared drawing still draws an empty frame with "… drew this".
- A list row leaves an indent for a number it does not have.
- The press glyphs offer only trash, play, on and off: nothing for "approve" or "confirm".

**How**: Each is in the kit or the view protocol; the first two matter most on a phone. Pictures are in `reviewers-LOOK` beside the worktrees; the measures are in `reviewers-DESIGN-REPORT.md` there.

## Comments

- 4 Dec: joined from AFTER-148, AFTER-149, AFTER-151, AFTER-155, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."
- 4 Dec, carried from AFTER-162 when it closed, its "Left" items: the line does not say it retries by itself; a failed region sits under "Nothing is drawn on this board yet"; the retry marks look like close presses; "could not draw" and "cannot be drawn" are both used; the drawing library logs an error on each try; the 44 px press on a canvas is proved by its style rule only, to be checked on the phone simulator at the install.
