import { z } from "zod/v4";

import { bothWidths, holdsOnly, part, words } from "../../part";
import { Column } from "../column/column";
import { SIGNED } from "./board.signature";

export const Board = part({
  name: "Board",
  description:
    "A kanban an agent fills, never HTML: Columns side by side, each named with how many it holds and growing with its cards. On phones, swipe sideways between columns. Elsewhere the columns stack in narrow cards and scroll sideways when needed. A Column whose cards wait on the person takes the waits tone, in a note beside the Ask they answer or a garden.ask Fact that shows it. A card in it is a Card with a Badge for its kind in the plain tone, since its Column carries its state, a Title, and a Markdown line of its links, where a ticket or pull request is a markdown link and a Tendy's id is its garden.",
  props: z.object({ name: words, children: holdsOnly(Column) }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    "standup",
    'standup = Board("Standup: cycle 33", [landed, review, building, next])',
    'landed = Column("Landed", [linked, chips], "plain")',
    'linked = Card([Badge("Feature", "plain"), Title("A garden is linked anywhere"), Markdown("[BOARD-11](https://example.com/board-11) · [#812](https://example.com/pull/812) · t-reed")])',
    'chips = Card([Badge("Fix", "plain"), Title("Chips wrap a long name"), Markdown("[#815](https://example.com/pull/815) · t-moss")])',
    'review = Column("In review", [kanban], "plain")',
    'kanban = Card([Badge("Feature", "plain"), Title("A kanban part agents draw with"), Markdown("[BOARD-14](https://example.com/board-14) · [#821](https://example.com/pull/821) · t-reed")])',
    'building = Column("Building", [zoom, drag, grow], "plain")',
    'zoom = Card([Badge("Feature", "plain"), Title("Every board zooms"), Markdown("[BOARD-08](https://example.com/board-08) · t-moss")])',
    'drag = Card([Badge("Feature", "plain"), Title("Elements are dragged to any place"), Markdown("[BOARD-10](https://example.com/board-10)")])',
    'grow = Card([Badge("Fix", "plain"), Title("A page grows to the room it needs"), Markdown("[BOARD-12](https://example.com/board-12)")])',
    'next = Column("Up next", [classes], "plain")',
    'classes = Card([Badge("Feature", "plain"), Title("Which classes may a page use?"), Markdown("[BOARD-15](https://example.com/board-15) · t-reed")])',
  ),
});
