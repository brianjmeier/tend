ID: AFTER-151
Status: wontfix
Status was: todo
Type: task
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# What the touch-sizes batch leaves

**Joined into AFTER-133** (What the look at 0.1.23 in the real app found) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: 30 Nov (FD-R301): the design look of the touch-sizes batch left these as "may wait".

**What**:

- The folder picker's title is cut with dots at 380 px ("The repository this garden's Tendies ..."), with no way to read the rest. It was so before the batch.
- Jump's rows are 36 px tall on a phone, and their descriptions are cut. Jump is the press used most on a phone.
- The narrow Combobox hint drops half its meaning ("Jump to a garden, or do something" becomes "Jump to a garden"), and a long name with no comma gets "Search", which nobody wrote.
- "Linear API key" leaves "key" alone on a line at 380 px.
- A card that lies wholly under the bubble at half draws no bar, so a selected card there shows no Comment press until it is brought into the open part. Right as built; say so if a covered card should bring itself into view when selected.

**How**: The first four are words and sizes in one file each. The last is a choice about the canvas, not a defect.

- 4 Dec: joined into AFTER-133. Brian, 4 Dec: "Merge the 16 into 9."
