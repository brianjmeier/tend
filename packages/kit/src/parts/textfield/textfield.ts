import { z } from "zod/v4"

import { Do } from "../../do"
import { part, words } from "../../part"
import { SIGNED } from "./textfield.signature"

export const TextField = part({
  name: "TextField",
  description: "A line of words to set, under its name. What is typed is handed on when you leave the box or press Enter.",
  props: z.object({ name: words, value: z.string(), does: Do.ref }),
  holds: "none",
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [TextField("Name", "Billing rewrite", @Do("name")), TextField("Account name", "", @Do("account"))])', narrow: true },
})
