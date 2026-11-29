import { z } from "zod/v4"

import { holdsAny, lines, part, words } from "../../part"
import { SIGNED } from "./conversation.signature"

export const Conversation = part({
  name: "Conversation",
  description: "The board of the garden in view with the conversation with its Tendy beside it, read live: what it holds two thirds wide, and one third wide the conversation: its first line is the Tendy's small picture and where its Tendy stands with how long ago, then its state words in a quieter tone (the state words alone when it has said nothing of where it stands), then what was said and the field to say more, with attach, the program and model and send. Where the garden is narrower than 720px it draws only what it holds, and the talk opens from the foot.",
  props: z.object({ name: words, children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: { text: lines('root = Stack("stack", [talk])', 'talk = Conversation("Talk", [Page("canvas"), Regions()])'), narrow: true },
})
