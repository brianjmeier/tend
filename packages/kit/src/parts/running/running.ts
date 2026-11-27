import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./running.signature"

export const Running = part({
  name: "Running",
  description: "Every role Tendies run as, each with how many Tendies run as it now, read live.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Running("Always running")])', narrow: true },
})
