import { z } from "zod/v4"

import { Do } from "../../do"
import { part, words } from "../../part"
import { SIGNED } from "./keyfield.signature"

export const KeyField = part({
  name: "KeyField",
  description: "The keys that do something. Change listens for the next keys pressed and hands them on.",
  props: z.object({ name: words, keys: words, does: Do.ref }),
  holds: "none",
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [KeyField("Step in", "Enter", @Do("step-in")), KeyField("Jump", "⌘K", @Do("jump"))])', narrow: false },
})
