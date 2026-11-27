import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./tendy.signature"

export const TALK = ["on", "off"] as const

export const Tendy = part({
  name: "Tendy",
  description: "The garden in view's Tendy, read live: its face, name and role, and Start a Tendy beside it. With talk on it has a field to talk to it; focusing the field dims the garden and opens the talk above it, put away with Esc.",
  props: z.object({ talk: z.enum(TALK) }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Tendy("on")])', narrow: true },
})
