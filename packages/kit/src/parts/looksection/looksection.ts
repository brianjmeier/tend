import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./looksection.signature"

export const LookSection = part({
  name: "LookSection",
  description: "The Look and keys section of Tend's settings: the appearance, Home's Tendy over other windows and its keys, and the table of keys. Drawn only where Tend's settings open; anywhere else it says so.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [LookSection()])', narrow: false },
})
