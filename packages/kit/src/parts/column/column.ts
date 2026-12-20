import { z } from "zod/v4";

import { holdsAny, part, words } from "../../part";
import { SIGNED } from "./column.signature";

export const Column = part({
  name: "Column",
  description:
    "One column of a Board, named with how many it holds. Its tone is waits when what it holds waits on the person, and plain otherwise.",
  props: z.object({
    name: words,
    children: holdsAny,
    tone: z.enum(["plain", "waits"]),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Column("Doing", [Card([Text("Draw the kit page.")])], "plain")])',
    narrow: false,
  },
});
