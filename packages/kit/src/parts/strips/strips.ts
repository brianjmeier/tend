import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./strips.signature"

export const Strips = part({
  name: "Strips",
  description: "The lines across the top of the garden in view, read live: changes to its layout to lock or discard, automations turned off, and the repository it works in.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Strips()])', narrow: true },
})
