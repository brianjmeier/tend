import { z } from "zod/v4"

import { Do } from "../../do"
import { part, words } from "../../part"
import { SIGNED } from "./picker.signature"

export const Picker = part({
  name: "Picker",
  description: "One of a list, picked from a menu. The value is the one picked, or nothing for none yet.",
  props: z.object({ name: words, value: z.string(), options: z.array(words).min(1), does: Do.ref }),
  holds: "none",
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Picker("Role", "Builder", ["Builder", "Reviewer", "Reader", "Gardener"], @Do("role")), Picker("Machine", "", ["This Mac", "devbox", "old-mini"], @Do("machine"))])', narrow: false },
})
