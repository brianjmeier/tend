import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./tendy.signature"

export const TALK = ["on", "off"] as const

export const STARTS = ["on", "off"] as const

export const Tendy = part({
  name: "Tendy",
  description: "The garden in view's Tendy, read live: its face, name and role, and, with start on, Start a Tendy beside it. With talk on it has a field to talk to it; focusing the field dims the garden and opens the talk above it, put away with Esc. With a page in view rather than a garden it draws no Tendy, only Start a Tendy where start is on.",
  props: z.object({ talk: z.enum(TALK), start: z.enum(STARTS) }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Tendy("on", "on")])', narrow: true },
})
