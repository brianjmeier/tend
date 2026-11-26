import { z } from "zod/v4"

import { part, words } from "../../part"

export const Label = part({
  name: "Label",
  description: "A small name over a run of things.",
  props: z.object({ words }),
  holds: "none",
  sample: { text: 'root = Label("Resting")', narrow: false },
})
