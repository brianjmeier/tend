import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./tendy.signature"

export const Tendy = part({
  name: "Tendy",
  description: "The garden's Tendy, standing in the bottom-right corner of the garden's body with a dot when something there waits on the person. Pressing it, or S, opens its bubble: where it stands, what was said, and the one composer, with Tend, Start a Tendy and Stop in it; pressing it again, or Esc, folds it. The person sizes the bubble with a press that steps through its sizes or by dragging its free edges. A Conversation draws it by itself, so a description names it only when it holds no Conversation.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Tendy()])', narrow: true },
})
