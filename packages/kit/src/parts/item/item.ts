import { z } from "zod/v4";

import { holdsOnly, part, words } from "../../part";
import { Press } from "../press/press";
import { SIGNED } from "./item.signature";

export const Item = part({
  name: "Item",
  description:
    'One record in Records: its title, where it comes from in words (empty when nothing needs saying), and the Presses that act on it. The label "set here" highlights a value set in this garden.',
  props: z.object({
    title: words,
    from: z.string(),
    children: holdsOnly(Press),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Records("Servers", [Item("notes", "Set here", [Press("Remove", "x", @Do("Remove the notes server."))])])])',
    narrow: false,
  },
});
