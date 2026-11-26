import { z } from "zod/v4"

import { anything, part, words } from "../../part"
import { SIGNED } from "./tab.signature"

export const Tab = part({
  name: "Tab",
  description: "One pane of Tabs, under its name.",
  props: z.object({ name: words, children: anything }),
  holds: "any",
  signed: SIGNED,
  sample: { text: 'root = Tabs("Panes", [Tab("One", [Text("A Tab holds whatever is put in it.")])])', narrow: false },
})
