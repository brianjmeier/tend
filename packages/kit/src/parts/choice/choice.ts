import { z } from "zod/v4"

import { Do } from "../../do"
import { part, words } from "../../part"
import { SIGNED } from "./choice.signature"

export const Choice = part({
  name: "Choice",
  description: "One of a few, all shown side by side. The value is the one chosen, or nothing for none yet.",
  props: z.object({ name: words, value: z.string(), options: z.array(words).min(2), does: Do.ref }),
  holds: "none",
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Choice("Theme", "Match the system", ["Match the system", "Light", "Dark"], @Do("theme")), Choice("Show gardens as", "", ["Cards", "Rows"], @Do("view"))])', narrow: true },
})
