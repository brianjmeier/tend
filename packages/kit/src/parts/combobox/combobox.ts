import { z } from "zod/v4";

import { Do } from "../../language";
import { holdsOnly, lines, part, shown, words } from "../../part";
import { Press } from "../press/press";
import { SIGNED } from "./combobox.signature";

export const Combobox = part({
  name: "Combobox",
  description:
    "A box to type in over a list of presses that narrows to what is typed. Nothing is picked until the person moves to it, and Enter presses only that. It is open while it is in the description; Esc or pressing the dimmed page does closes.",
  props: z.object({ name: words, closes: Do.ref, children: holdsOnly(Press) }),
  controls: { closes: shown("Close") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [jump])',
      'jump = Combobox("Jump to a garden, or do something", @Do("Close the jump box and leave the page as it was."), [home, billing, kit, settings])',
      'home = Press("Home", "home", @Do("Open Home."))',
      'billing = Press("Billing rewrite", "sprout", @Do("Open the Billing rewrite garden."))',
      'kit = Press("The kit", "list", @Do("Open the page that shows every part of the kit."))',
      'settings = Press("Settings", "settings", @Do("Open Settings."))',
    ),
    narrow: true,
  },
});
