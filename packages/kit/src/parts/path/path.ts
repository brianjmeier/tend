import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./path.signature"

export const Path = part({
  name: "Path",
  description: "Where you are, read live: a step for each garden from Home to the one in view, each pressed to step there, and Out, which steps to the garden around it.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Path("Where you are")])', narrow: true },
})
