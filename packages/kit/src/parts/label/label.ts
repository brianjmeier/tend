import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./label.signature"

export const Label = part({
  name: "Label",
  description: "A small name over a run of things.",
  props: z.object({ words }),
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Label("Resting")])', narrow: false },
})
