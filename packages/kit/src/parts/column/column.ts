import { z } from "zod/v4"

import { anything, part, words } from "../../part"
import { SIGNED } from "./column.signature"

export const Column = part({
  name: "Column",
  description: "One column of a Board.",
  props: z.object({ name: words, children: anything }),
  holds: "any",
  signed: SIGNED,
  sample: { text: 'root = Column("Doing", [Card([Text("Draw the kit page.")])])', narrow: false },
})
