ID: AFTER-155
Status: wontfix
Status was: todo
Type: task
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# What the Reviewers look found in the kit

**Joined into AFTER-133** (What the look at 0.1.23 in the real app found) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: 1 Dec (FD-R304): the design look of AFTER-106 measured these on the kit's own parts. Each shows on every toolkit's board, not only this one.

**What**:

- On a phone a Tendy's drawing is scaled to fit (43 % at 390), so its text is about 6 px and a press on it 19 px tall. A card-shaped drawing should be drawn at the column's width.
- A row's confirm is always drawn as danger: the confirming press in red and Cancel focused, also for "Start its review" or "Approve it". A toolkit should be able to say a confirm is not destructive.
- A press on a drawing that opens a field labels it with the tool's input name in a code face, cuts its hint, makes it one line, and shows "Fill in …" in red before anything is typed. The label should be the field's description, the field as wide as the card and multi-line, the refusal only after a send.
- A row that opens a Tendy loses its number to the opening glyph, so held and being-read cards cannot be named by their pull request number.
- A cleared drawing still draws an empty frame with "… drew this".
- A list row leaves an indent for a number it does not have.
- The press glyphs offer only trash, play, on and off: nothing for "approve" or "confirm".

**How**: Each is in the kit or the view protocol; the first two matter most on a phone. Pictures are in `reviewers-LOOK` beside the worktrees; the measures are in `reviewers-DESIGN-REPORT.md` there.

- 4 Dec: joined into AFTER-133. Brian, 4 Dec: "Merge the 16 into 9."
