import { z } from "zod/v4"

import { Do } from "../../do"
import { part, words } from "../../part"
import { SIGNED } from "./switch.signature"

export const Switch = part({
  name: "Switch",
  description: "Something that is on or off, under its name.",
  props: z.object({ name: words, on: z.boolean(), does: Do.ref }),
  holds: "none",
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Switch("Starts work by itself", true, @Do("auto")), Switch("Tendy stands out of the bar", false, @Do("tall"))])', narrow: false },
})
