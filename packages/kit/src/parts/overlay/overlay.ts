import { z } from "zod/v4";

import { Do } from "../../language";
import { holdsAny, lines, part, shown, words } from "../../part";
import { SIGNED } from "./overlay.signature";

export const Overlay = part({
  name: "Overlay",
  description:
    "Covers and dims what is behind it, and holds whatever is put in it on one solid surface. It is open while it is in the description; pressing the dimmed page, Esc or its own way out does closes.",
  props: z.object({ name: words, closes: Do.ref, children: holdsAny }),
  controls: { closes: shown("Close") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [talk])',
      'talk = Overlay("Talking to Fern", @Do("Put the talk with Fern away, and keep it as it is."), [Label("Fern"), Text("The totals are in minor units now. Shall I run the migration tonight?"), answers])',
      'answers = Stack("row", [Press("Tonight", "check", @Do("Run the migration of the charges table tonight.")), Press("Not yet", "clock", @Do("Wait, and ask again before running the migration."))])',
    ),
    narrow: true,
  },
});
