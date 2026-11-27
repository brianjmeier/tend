import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./next.signature"

export const Next = part({
  name: "Next",
  description: "A press, also N, that goes to the next thing waiting on the person in this garden, or says where the nearest one is when nothing here waits.",
  props: z.object({ word: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("row", [Next("Next that needs you")])', narrow: false },
})
