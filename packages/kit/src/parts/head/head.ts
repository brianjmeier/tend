import { z } from "zod/v4"

import { holdsAny, part } from "../../part"
import { SIGNED } from "./head.signature"

export const Head = part({
  name: "Head",
  description: "The garden in view, read live: its name, its Tendy and role, and the machine it runs on, with a press that renames its Tendy where the client may. Holds any part, drawn to its right.",
  props: z.object({ children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Head([Open("Settings", "settings", "settings")])])', narrow: true },
})
