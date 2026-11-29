import { z } from "zod/v4"

import { holdsAny, lines, part, words } from "../../part"
import { SIGNED } from "./conversation.signature"

export const Conversation = part({
  name: "Conversation",
  description: "The garden in view as one canvas, read live: what it holds sits in its order on a dotted ground that a drag, a wheel or two fingers pan and that ctrl-wheel, a pinch or the corner's zoom out, back to 100 %, zoom in and Fit zoom. Where the garden is 720px or wider the conversation with its Tendy floats over the canvas's right side: its first line is the Tendy's small picture and where its Tendy stands with how long ago, then its state words in a quieter tone (the state words alone when it has said nothing of where it stands), then what was said and the field to say more, with attach, the program and model and send. Narrower, only the canvas is drawn, and the talk opens from the foot.",
  props: z.object({ name: words, children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: { text: lines('root = Stack("stack", [talk])', 'talk = Conversation("Talk", [Page("canvas"), Regions()])'), narrow: true },
})
