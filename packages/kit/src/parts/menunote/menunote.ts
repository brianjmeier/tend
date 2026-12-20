import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./menunote.signature";

export const MenuNote = part({
  name: "MenuNote",
  description:
    "A line of words in a Menu that nobody presses, such as why a choice is missing.",
  props: z.object({ words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Menu("Machine", @Do("Close the machine menu and change nothing."), [Press("This machine", "home", @Do("Run this Tendy on this machine from now on.")), MenuNote("The devbox is not linked yet, so it is not offered.")])])',
    narrow: false,
  },
});
