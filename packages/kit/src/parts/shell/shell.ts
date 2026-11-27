import { z } from "zod/v4"

import { holdsAny, lines, part } from "../../part"
import { SIGNED } from "./shell.signature"

export const Shell = part({
  name: "Shell",
  description: "The layout round a garden. Holds any part: a Sidebar goes to its side, a Bar to its top or its foot, a covering part over it, and the rest is its body, which scrolls.",
  props: z.object({ children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [frame])',
      "frame = Shell([side, top, body, foot])",
      'side = Sidebar("Gardens", [Title("Tend"), Gardens("Gardens"), sideFoot])',
      'sideFoot = Bar("foot", [Machines("line"), Open("Settings", "settings", "settings"), Open("The kit", "list", "kit")])',
      'top = Bar("top", [Path("Where you are"), Jump("Jump")])',
      'body = Stack("stack", [Head([Open("Settings", "settings", "settings")]), Says("Two gardens growing."), Section("Growing here", "cards", [Plot("t-moss", []), Plot("t-fern", [])])])',
      'foot = Bar("foot", [Tendy("on", "on")])',
    ),
    narrow: true,
  },
})
