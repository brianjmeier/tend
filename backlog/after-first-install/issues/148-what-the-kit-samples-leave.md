ID: AFTER-148
Status: wontfix
Status was: todo
Type: task
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# What the kit samples leave

**Joined into AFTER-133** (What the look at 0.1.23 in the real app found) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: 30 Nov (FD-R299): the code review and the design look of the kit-samples batch left these as "may wait".

**What**:

- Raw ids show on the kit page: in Need's and Tie's own "not here" lines and in a path in a Proposals sample.
- Sketch's line "The drawing is not shown here yet." carries no mark, so the guard on samples counts it as content. The guard cannot see an unmarked stub line.
- The kit page maps part names to gardens by name, with a default for the rest.
- The kit page's hand-written page book overrides the window's; the dev entry still builds a second one that is never read there.
- At 380 px the Asks sample can slide sideways by 6 px, and Listed, Regions and Tie lose a few pixels at the edge of their box.
- Regions collapses to one letter per line in its narrow copy (older than this batch).
- The cap on a sample's height has no test (see AFTER-147).

**How**: Each is small and in the kit page or one part's own line; take them with the next pass on the kit page.

- 4 Dec: joined into AFTER-133. Brian, 4 Dec: "Merge the 16 into 9."
