import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./details.signature"

export const Details = part({
  name: "Details",
  description: "The garden in view's own Tendy in a line, read live: its state, how long it has grown, how many Tendies grow inside it and when its machine was last heard, the line it last said unless a Conversation draws the talk beside the board, and a press to open its terminal.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Details("About Moss")])', narrow: true },
})
