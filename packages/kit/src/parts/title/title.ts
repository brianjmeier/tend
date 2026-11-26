import { z } from "zod/v4"

import { part, words } from "../../part"

export const Title = part({
  name: "Title",
  description: "A name, large.",
  props: z.object({ words }),
  holds: "none",
  sample: { text: 'root = Title("Gardens")', narrow: false },
})
