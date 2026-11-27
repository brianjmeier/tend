import { z } from "zod/v4"

import { Do } from "../../language"
import { holdsAny, lines, part, words } from "../../part"
import { SIGNED } from "./overlay.signature"

export const Overlay = part({
  name: "Overlay",
  description: "Covers and dims what is behind it, and holds whatever is put in it on one solid surface. It is open while it is in the description; pressing the dimmed page, Esc or its own way out does closes.",
  props: z.object({ name: words, closes: Do.ref, children: holdsAny }),
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [talk])',
      'talk = Overlay("Talking to Fern", @Do("put away"), [Label("Fern"), Text("The totals are in minor units now. Shall I run the migration tonight?"), answers])',
      'answers = Stack("row", [Press("Tonight", "check", @Do("tonight")), Press("Not yet", "clock", @Do("not yet"))])',
    ),
    narrow: true,
  },
})
