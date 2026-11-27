import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./proposals.signature"

export const Proposals = part({
  name: "Proposals",
  description: "What waits on the person in one region of the garden in view without being a question: each name a Tendy proposes, each deletion proposed, and each call waiting for a machine's link, read live with its presses.",
  props: z.object({ region: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Proposals("asks")])', narrow: true },
})
