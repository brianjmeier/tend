import { z } from "zod/v4"

import { holdsAny, part } from "../../part"
import { SIGNED } from "./tendy.signature"

export const TALK = ["on", "off"] as const

export const STARTS = ["on", "off"] as const

export const Tendy = part({
  name: "Tendy",
  description: "The Tendy of the garden in view, or of the terminal in view, read live: its face, name and role, then with talk on a field to talk to it, unless a Conversation draws the talk beside its garden's board, and while that conversation is not on screen a line saying where its Tendy stands with how long ago (its state words when it has said nothing of where it stands), then the parts it holds, which act on its garden, then with start on Start a Tendy inside its garden, and Stop. Focusing the field dims the garden and opens the talk above it, put away with Esc. With a page in view rather than a garden or a terminal it draws nothing.",
  props: z.object({ talk: z.enum(TALK), start: z.enum(STARTS), children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Tendy("on", "on", [Next("Tend")])])', narrow: true },
})
