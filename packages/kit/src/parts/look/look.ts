import { z } from "zod/v4";

import { Do } from "../../language";
import { lines, part, shown, words } from "../../part";
import { SIGNED } from "./look.signature";

export const Look = part({
  name: "Look",
  description:
    'A press on one Node or Entity inside a Diagram (by its id): what the Tendy is told when the person presses Look on that box, such as @Do("Show the person src/roster.ts:40-88 and explain what this change does there."). At most one Look per box.',
  props: z.object({ target: words, does: Do.ref }),
  controls: { does: shown("Look") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [map])',
      'map = Diagram("Roster change", "map", [roster, board, Edge("roster", "board", "change pulse", "solid", "", "same"), Look("roster", @Do("Show the person apps/daemon/src/roster.ts where the roster is built once per change, and explain why."))])',
      'roster = Node("roster", "Roster", ["built once per change"], "", "changed")',
      'board = Node("board", "Board", ["reads the roster"], "", "same")',
    ),
    narrow: false,
  },
});
