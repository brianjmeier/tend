import { z } from "zod/v4";

import { holdsOnly, lines, part, words } from "../../part";
import { Hold } from "../hold/hold";
import { Tie } from "../tie/tie";
import { SIGNED } from "./piece.signature";

const count = z.number().int().min(0);

export const Piece = part({
  name: "Piece",
  description:
    "One piece of work on a Board: its name, the Tendy who has it, a line on its state, its reference (empty when it has none) and how many of its checks pass (0 of 0 when it has none). Pressing the Tendy's name steps into that garden.",
  props: z.object({
    name: words,
    by: words,
    state: words,
    ref: z.string(),
    passed: count,
    checks: count,
    children: holdsOnly(Tie, Hold),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("cards", [limiter, migration])',
      'limiter = Piece("Rate limiter per endpoint", "t-reed", "Carrying it to main.", "#482", 11, 12, [Tie("waits for the cap to be decided", "t-tidal-wren")])',
      'migration = Piece("Drop legacy charge columns", "t-moss", "Written. The migration has not run.", "", 0, 0, [hold])',
      'hold = Hold("t-pale-rush", "Moss\'s migration of the charges table", "It drops a column three services still read.", @Do("Let Thistle run the migration of the charges table now."), @Do("Keep the migration of the charges table held until the three services stop reading the column."))',
    ),
    narrow: true,
  },
});
