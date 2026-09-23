# Layered layout: BD-24, BD-25 and BD-26, before and after

Branch `claude/board-layered-layout`, stacked on `claude/board-place-and-reader`. The base is that branch at `fcc0a8b3`.

Every board was drawn by the scorecard's generator (`tooling/board-scorecard-corpus.ts`). The generator is the audit's `gen.ts`, pointed at `tend/kit`. It drives the real `boardFlowchart` and `boardFlowchartRevise` actions and the daemon's `applyBoardPatch`. Every agent image was rendered by the daemon's `boardToImage` from the board as stored, and every table row was scored by this branch's scorer on the board as stored: what `applyBoardPatch` wrote, which is what the canvas paints and the agent sees. (Before the review fixes, the scorecard and the images scored a second routing pass instead, which is not what the daemon stores for 12 and 13.) The screenshots are the visual harness (`visual.html?state=whiteboard`) after **Fit the drawing**, on desk (1440×1000) and iPad landscape (1366×1024 at 2x).

There are two befores, and they differ. The base's committed fixtures are the audit's drawings, made with the helpers at 615df5b3. The base's own `tend/kit` helpers already draw 9 of the 11 helper fixtures differently: other box widths and x positions. **This branch's layout is measured against the generator run on the base's helpers.** The committed fixtures are shown too, because the base's baseline holds them.

| File | What it shows |
| --- | --- |
| `corpus-montage-before-after.png` | All 14 fixtures, before (the base's committed fixtures) and after, each captioned with its scores. |
| `NN-*.agent-image.before.png`, `NN-*.agent-image.after.png` | The agent's image of fixtures 01, 04 and 05 (BD-24), 10 and 13 (BD-25), 05 and 09 (BD-26), and 12 (a known regression, below). |
| `NN-*.before.desk.png`, `NN-*.after.desk.png`, `NN-*.before.ipad-land.png`, `NN-*.after.ipad-land.png` | The same fixtures in the harness after Fit, on desk and on iPad; fixture 12 on desk only. The harness adds a fixture's shapes in one patch, and that patch routes them again, so for 12 and 13 it shows the drawing after the next patch, not the stored one (see "12 and 13 after the next patch" in `scorecard.txt`). |
| `scorecard.txt` | The committed fixtures, the generator on the base's helpers, the same drawn with this branch's router, and after, each as stored. Then 12 and 13 after the next patch, and every cell that moved, measured from each before. |
| `helper-tests-on-base.txt` | Which of this branch's tests fail with the base's layout, with the base's router, on this branch's first head, and with the dummy slots switched off. |
| `tests-run.txt` | The scorecard, the generator, the router and the helper suites on this branch. |

## What each ticket shows

### BD-24

- **Criterion not met as written: the generator does not reproduce the frozen fixtures.** Run on the base's helpers, it matches the committed fixtures only on 02, 07, 08, 11 and 14. The other nine differ in box widths and x positions (listed in `scorecard.txt`), and six of them score differently. For example, 03 has 0 crossings, not 1, and 06 has 0 crossings and 0 overlaps, not 2 and 1. The cause is that the audit froze its fixtures from the helpers at 615df5b3, and `tend/kit`'s helpers had changed since. The generator does reproduce itself: `tooling/board-scorecard.test.ts` holds every committed fixture to what it draws today.
- Before, "logs: stays up" was the last box of the SIGTERM example, and its arrow climbed back up into the question. "iPad Safari" sat at the bottom of 05, and "agent tool call" at the far right of 04. After, every source starts on rank 0, and the misrank count is 0 on every fixture. That target is now an assertion.

### BD-25

- In fixture 10, only the long label's box is wide.
- In every helper fixture, text fills 15 % or more of the helper's own boxes. That target is now an assertion. The table's whole-board fill runs 12–23 %, against 5–10 % from the base's helpers; 11's 12 % includes the user's own boxes.
- No helper box's label overflows it in any fixture.
- **"Every extent shrinks" is met by area, not by both sides.** The scorecard test now asserts it against the audit's extents. Every helper fixture covers less area and is no taller. 01 and 11 are wider, and the test names them. In 01, BD-24 puts the two SIGTERM claims side by side. In 11, the first diagram steps past the user's zig-zag (BD-31).
- Measured against the base's own helpers, 10's area grows (160×570 to 275×344). The base wrapped the long label in a 160 px box, and BD-25 sizes a box to its label on one line.

### BD-26

- Fixture 05 has 0 crossings, and the helper test now asks for 0, not the ticket's "at most 1". At most 1 passed with the base's grid placer as soon as the router's crossing cost was 80 (grid + 80 draws 1), so it proved the router, not the layout. This layout with the base's cost of 40 draws 3. BD-26's criterion needs both changes; 0 fails without either (`helper-tests-on-base.txt`).
- 05 still has one shared run: context code → GitHub and GitHub → context code are drawn port to port on one slanted shaft, one head at each end. The scorer counted only axis-aligned runs before the review fixes, so it scored 0; it now counts slanted runs, and 05 is a BD-28 todo again.
- In 09, the root sits centred over its fan and the join centred under it, each within 1 px.
- No arrow runs through a box on any fixture.
- **A parent with one child now sits on that child's axis, even when a loop back runs past them.** This is new since the first review. An edge that skips ranks passes a dummy slot in each rank it crosses. Before, a dummy pulled twice as hard as a node, so a loop back pushed the spine off its line. 13's main chain staircased right from "green?" down, and 05's "agent programs" hung 62 px left of "zellij". Now a dummy's pull counts only against other dummies, and the edge passing by takes the slack. In every fixture, each edge from a parent with one child to a child with one parent is vertical (or horizontal in LR), to the pixel. The exceptions are the loops back and fixture 12's revision (below).
- **The dummy slots have a test that fails without them.** In "a long edge is ordered like any other" (`layered-layout.test.ts`), the long edge's slot is what orders its end on the right side. "No edge is routed through a box" and "laying out the same source twice gives identical shapes" also pass on the base, because the router already steers round boxes and the grid placer was already deterministic. They stay as guards, and their comments say so.

## The router's crossing cost (`packages/boards/src/board-route.ts`)

With the spine straight, 05's loop back ("agent programs" to "tend daemon") could go two ways. Round the left costs 609 in the router's units. Through the middle of the drawing, crossing three arrows at 40 each, costs 605. The router took the middle, so 05 went from 0 crossings to 3.

A crossing now costs 80, dearer than two bends. The route goes round, and 05 has 0 crossings.

This change is in `packages/boards`, so it moves every auto arrow the router re-routes, including arrows a person drew. Proof:
- `board-route.test.ts` has a new test, "a route goes 60 px further round rather than cross an arrow". It fails at 40.
- Every `packages/boards`, renderer board and `session-boards` test passes.
- On the base's own drawings, the new cost alone takes 05 from 3 crossings to 1 and leaves the rest as they were (the third table in `scorecard.txt`, the generator run with the base's layout and this router).

It is the smallest change that keeps BD-26's crossing criterion with the spine straight. It is outside BD-24, BD-25 and BD-26: the router's costs are BD-28's, and **it is an open question for Brian**. Without it, this branch cannot meet BD-26's crossing criterion, and 05 draws 3 crossings, as the base does.

## Gate

Measured from the generator on the base's helpers, 61 cells improve. **Eleven are worse:**

- **Diagonal share, on 8 helper fixtures** (01 0→40, 03 14→29, 04 29→50, 05 9→56, 06 10→100, 09 7→18, 12 6→19 and 14 25→50). This is a regression of the corpus, and the baseline's re-record would absorb it, so the scorecard test records it instead: "measured from the baseline before the layered layout, only the recorded cells are worse" compares today's baseline with fcc0a8b3's (frozen beside it as `drawing-scorecard-before-layout.json`), lists these eight cells, and requires each to be a BD-29 todo. A fixture that recovers must leave the list. The cause: a layered layout centres a parent over several children and a join under several parents, and the router draws a clear line straight, so a fan comes out as diagonals. No parent with one child is off its axis. 01's "no diagonal segment" was an assertion on the base only because the misrank stacked both SIGTERM claims in one column; BD-24 puts them side by side over one question, and the target is now a BD-29 todo. This turns a passing assertion into a todo, and BD-29's `elbow` route is what gives it back.
- **12 climbs 0 → 1** (below, BD-38).
- **09 clashes 1 → 2.** Each outer child takes the fan's head and the join's tail at one side's midpoint (below, BD-28). Against the base's committed 09 it is 3 → 2.
- **10's area**, as above.

Leaders on 12 and 13 are on BD-27's todo list; 13 improves (3 → 2), and 12 stays at 1. Their loops back now run beside a straight spine, and the label placer moves a label only along its shaft's midpoint line.

## Known problems this PR leaves, and who owns them

Each is now counted by the scorecard, and each fixture is a todo of the ticket named.

- **06: the option labels tell the wrong story (BD-27).** The four options fan from one apex, and the labels stack in one column at x ≈ 440 with two dotted leaders that run into one line. "portable" (tmux) sits at the top beside zellij's shaft, and "native" (own PTY host) at the bottom beside ssh multiplexer's. "fast" and "remote" sit on their own shafts (5.8 and 5.1 px from them, 50 and 37 px from the next), but in the same column. The scorecard counts 2 strays, and 06 is not better than the base for a reader: the base overprinted "portable" and "native", and this draws them beside the wrong options. The placer moves a label only along y at its shaft's midpoint, and counts the whole bounding box of each long diagonal as an obstacle; with every midpoint on one level, there is nowhere to go. That is BD-27's cause and fix, in `board-layout.ts`.
- **13: the two loops' "no" labels are interchangeable (BD-27).** As stored, green? → run agent and approved? → run agent climb two parallel shafts 12 px apart and share the leg into "run agent" (1 shared run, BD-28). green?'s "no" is lifted to the top-left beside that shared leg, and approved?'s "no" sits on its own outer shaft level with green?, where a reader expects green?'s exit. The scorecard counts 2 strays. 12's "unsure" is lifted below the drawing beside Publish → Notify (1 stray).
- **Loops back land on a box where another arrow leaves it (BD-28).** In 04, the return edge enters "agent tool call" where the edge to "tend CLI" leaves (1 clash). In 05, context code and GitHub share one shaft (2 clashes, one at each box; the source has both edges). In 09, each outer child takes the fan's head and the join's tail at one side (2 clashes). In 13, the next patch moves green? → run agent off the shared leg and into "run agent" at the bottom, where run agent → "needs input?" leaves (the harness screenshot and the next-patch table show it: 1 clash). Every arrow uses a side's midpoint; BD-28 spreads ports along a side.
- **12 and 13 are not the router's fixed point.** The daemon routes each auto arrow once per patch, in stack order, against the routes the later arrows had before that patch. The next patch that moves anything re-routes 12's Publish → Notify (1 crossing → 0) and 13's green? → run agent (shared 1 → 0, clashes 0 → 1). A scorecard test names exactly these two, so new drift fails. The router is BD-28's.
- **09: the outer children's elbows frame the drawing (BD-29, BD-28).** The three inner children get diagonals, and the two outer ones get elbows that run down the outer channels. The fan uses two idioms. BD-29's elbow route draws the whole fan one way.
- **12: the revision regresses (BD-38).** Longest-path ranks put "Publish" a rank below "Ask a human" in a fresh layout. The revision lens keeps "Publish" where 03 drew it, so the new "Ask a human" lands a rank below it, and its arrow into Publish points up against the flow. On the base, both sat on one rank. Publish → Notify is routed round the right of "Ask a human". The committed fixture holds this drawing because the generator holds every fixture to what `tend/kit` draws today, not because it is wanted: the scorecard's new `climbs` count is 1, a BD-38 todo, and the corpus builder names it. BD-38 places a new node on its parent's centre line in the free slot of its rank. See `12-revised-flowchart.*`.
- **A label is drawn on its own shaft with no knockout (BD-27).** The line strikes through the word, and diagonals make this more frequent. BD-27's outcome keeps a label on its shaft "with its knockout".
- **The `px desk` column is optimistic for wide drawings (BD-23's scorecard).** It assumes a 1440×1000 sheet. In the desk harness, the board pane is about 720 px wide beside the chat, so 04 fits at 51 % and its labels render at about 6 px, not 12 px. On the phone, Fit ignores the tab strip and the toolbar, so 13 is clipped at both ends. That is renderer code and Fable's (D-04). Both problems exist on the base too.

## Decisions taken

- **Box size.** BD-35's box `size` field does not exist yet, so labels stay at 12 px and the sizing is in pixels.
- **Room inside a box.** A box is as wide as its label on one line, up to the board's 320 px text wrap width. On top of that, a diamond gets 1.5× the text width and an ellipse 1.2×, because their middle row is narrower than the box.
- **One height per rank.** This applies in both directions. In LR, the boxes of a column share a height and are centred in the column.
- **Gaps.** Components are 96 px apart (twice the neighbour gap). A self-loop reaches 24 px out of its box.
- **A dummy's pull counts only where no node's does.** This is the limit of a vanishing dummy weight, solved exactly: a node wins every tie with an edge passing by.
- **The router's crossing cost is 80** (open question above).
- **Scorer changes from the review.** The scorecard scores each board as stored, not after a second routing pass. `shared` counts two slanted segments on one line. Three counts are new, each a target whose misses are todos: `strays` (an edge label another arrow runs within 20 px of its own, BD-27), `climbs` (a forward edge whose target lies wholly before its source along the reading direction, BD-38) and `clashes` (a head within 3 px of where another arrow leaves the same box, BD-28). The 20 px is a line of 12 px text and its gap: 13's two "no" labels have the other loop 0 and 15.5 px further than their own, and the nearest clear case in the corpus (11's "yes") has it 24 px further.
- **Scorer change.** The scorecard's misrank count now reads a diagram's direction only from edges between boxes that share a row or a column, when there are any. Otherwise a wide centred fan read as sideways. The change leaves every base score the same.
