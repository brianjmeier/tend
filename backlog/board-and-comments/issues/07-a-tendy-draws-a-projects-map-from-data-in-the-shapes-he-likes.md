ID: BOARD-07
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-12-01
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# A Tendy draws a project's map from data, in the shapes he likes

**Why**: On 1 Dec he showed a page a Tendy had written by hand on its board as "a better example of visuals that I like". Written as html it broke in the ways hand-written pages do: a title in dark ink on dark paper, cards cut at the card's right edge, a legend and a footnote explaining the arrows, raw numbers where a person reads names. The shapes were right; the drawing should be Tend's.

**What**: Three shapes a Tendy fills with data and Tend draws, in the kit beside the Table and the Graph (AFTER-172), with no legend anywhere: a mark that needs explaining is renamed until it does not.

- A goal in the centre with what feeds it around it: each feeder a card with a title, one line, a state in words and how far along it is; an edge may say that something moved elsewhere, in words on the edge.
- Steps in order, each a card with a state, and beside each step small groups of chips under a heading in words (what it closes, what it waits on, what it leans on).
- Chips grouped by state under headed cards (done, in review, not started), each chip a name a person reads, pressed to open what it names.

Invented example for tests: a garden "Orchard" with the goal "Harvest ready", feeders "Pruning", "Irrigation" and "Netting", and steps "Survey", "Order nets", "Hang nets".

**How**: After the parts lane lands. Start from the Graph's layout and the Table's groups before adding a part: the first shape may be a Graph with one node marked as the goal, the third a Table grouped by state. Limits by code where the data is accepted, as the Graph has. Phone first: every shape fits a narrow screen without a sideways scroll. A design look at 1440 dark and 390 light before it lands.
