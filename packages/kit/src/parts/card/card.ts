import { z } from "zod/v4"

import { anything, part } from "../../part"
import { SIGNED } from "./card.signature"

export const Card = part({
  name: "Card",
  description: "A surface that holds whatever is put in it.",
  props: z.object({ children: anything }),
  holds: "any",
  signed: SIGNED,
  sample: { text: 'root = Card([Label("Now"), Title("The kit page"), Text("Every part, drawn from a description."), Badge("Going", "good")])', narrow: false },
})
