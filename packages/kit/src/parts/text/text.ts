import { z } from "zod/v4"

import { part, words } from "../../part"

export const Text = part({
  name: "Text",
  description: "A paragraph.",
  props: z.object({ words }),
  holds: "none",
  sample: { text: 'root = Text("A Tendy works in its garden and says what it needs.")', narrow: false },
})
