import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./gardens.signature"

export const Gardens = part({
  name: "Gardens",
  description: "Every garden, as a tree from Home, read live. The garden in view is marked, the gardens on the way to it are opened, and one with something waiting on the person carries a mark while it is out of view. Pressing a row steps into that garden.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Gardens("Gardens")])', narrow: true },
})
