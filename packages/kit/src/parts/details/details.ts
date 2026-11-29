import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./details.signature"

export const Details = part({
  name: "Details",
  description: "A press to open the terminal of the garden in view's own Tendy. Where that Tendy stands heads its conversation, or the foot when the conversation is not on screen, so Details draws no line of its own.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Details("About Moss")])', narrow: true },
})
