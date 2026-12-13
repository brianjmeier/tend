import { z } from "zod/v4"

import { holdsOnly, part, words } from "../../part"
import { Press } from "../press/press"
import { SIGNED } from "./item.signature"

export const Item = part({
  name: "Item",
  description: "One record in Records: its title, where it comes from in words (empty when nothing needs saying), the Presses that act on it, and the tone of where it comes from: here for a record set where it is shown, above for one from elsewhere.",
  props: z.object({ title: words, from: z.string(), children: holdsOnly(Press), tone: z.enum(["here", "above"]) }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Records("Servers", [Item("notes", "Set here", [Press("Remove", "x", @Do("Remove the notes server."))], "here")])])', narrow: false },
})
