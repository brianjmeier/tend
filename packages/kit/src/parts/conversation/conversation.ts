import { z } from "zod/v4"

import { holdsAny, lines, part, words } from "../../part"
import { SIGNED } from "./conversation.signature"

export const Conversation = part({
  name: "Conversation",
  description: "The garden in view as one canvas, read live: what it holds sits in its order on a dotted ground that a drag, a wheel or two fingers pan and that ctrl-wheel, a pinch or the corner's zoom out, back to 100 %, zoom in and Fit zoom. The garden's Tendy stands in the canvas's bottom-right corner, not panned or zoomed, and its bubble is the conversation with it, as the Tendy part draws it. Its name is kept for the descriptions that already name it and is not drawn.",
  props: z.object({ name: words, children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: { text: lines('root = Stack("stack", [talk])', 'talk = Conversation("Talk", [Page("canvas"), Regions()])'), narrow: true },
})
