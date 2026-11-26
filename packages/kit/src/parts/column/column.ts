import { z } from "zod/v4"

import { anything, part, words } from "../../part"

export const Column = part({
  name: "Column",
  description: "One column of a Board.",
  props: z.object({ name: words, children: anything }),
  holds: "any",
  sample: { text: 'root = Column("Doing", [Card([Text("Draw the kit page.")])])', narrow: false },
})
