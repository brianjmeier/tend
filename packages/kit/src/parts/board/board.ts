import { z } from "zod/v4"

import { lines, part, words } from "../../part"
import { Column } from "../column/column"
import { SIGNED } from "./board.signature"

export const Board = part({
  name: "Board",
  description: "Columns side by side, each holding whatever is put in it. Stacks them when narrow.",
  props: z.object({ name: words, children: z.array(Column.ref) }),
  holds: [Column.name],
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Board("The way of working", [look, ask, build])',
      'look = Column("Look", [Card([Text("Read the ticket.")])])',
      'ask = Column("Ask", [Card([Text("Which ledger does it move to?"), Badge("Waiting on you", "warn")])])',
      'build = Column("Build", [])',
    ),
    narrow: true,
  },
})
