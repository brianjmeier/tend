import { z } from "zod/v4"

import { holdsAny, lines, part, words } from "../../part"
import { SIGNED } from "./sidebar.signature"

export const Sidebar = part({
  name: "Sidebar",
  description: "A side column, named, holding any part from top to bottom; a Bar put in it sits at its foot. The person can hide it and open it again, which tells no one.",
  props: z.object({ name: words, children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines('root = Stack("stack", [side])', 'side = Sidebar("Gardens", [Wordmark("Tend", "sprout", "initial"), Gardens("Gardens"), foot])', 'foot = Bar("foot", [Open("Settings", "settings", "settings"), Open("The kit", "list", "kit")])'),
    narrow: false,
  },
})
