import { z } from "zod/v4"

import { holdsAny, part } from "../../part"
import { SIGNED } from "./head.signature"

export const Head = part({
  name: "Head",
  description: "The garden in view as one strip under its tab, read live: Out, the gardens around it, its name, its Tendy and role, and the machine it runs on. Holds any part, drawn at the strip's end. A garden whose description names no Head gets one drawn first.",
  props: z.object({ children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Head([Open("Settings", "settings", "settings")])])', narrow: true },
})
