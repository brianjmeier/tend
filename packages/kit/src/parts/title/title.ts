import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./title.signature"

export const Title = part({
  name: "Title",
  description: "A name, large.",
  props: z.object({ words }),
  holds: "none",
  signed: SIGNED,
  sample: { text: 'root = Title("Gardens")', narrow: false },
})
