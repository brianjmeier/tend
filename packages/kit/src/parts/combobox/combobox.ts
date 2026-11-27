import { z } from "zod/v4"

import { Do } from "../../language"
import { holdsOnly, lines, part, words } from "../../part"
import { Press } from "../press/press"
import { SIGNED } from "./combobox.signature"

export const Combobox = part({
  name: "Combobox",
  description: "A box to type in over a list of presses that narrows to what is typed. Nothing is picked until the person moves to it, and Enter presses only that. It is open while it is in the description; Esc or pressing the dimmed page does closes.",
  props: z.object({ name: words, closes: Do.ref, children: holdsOnly(Press) }),
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [jump])',
      'jump = Combobox("Jump to a garden, or do something", @Do("close"), [home, billing, kit, settings])',
      'home = Press("Home", "home", @Do("home"))',
      'billing = Press("Billing rewrite", "leaf", @Do("billing rewrite"))',
      'kit = Press("The kit", "list", @Do("the kit"))',
      'settings = Press("Settings", "settings", @Do("settings"))',
    ),
    narrow: true,
  },
})
