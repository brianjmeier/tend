import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./updatessection.signature"

export const UpdatesSection = part({
  name: "UpdatesSection",
  description: "The Updates section of Tend's settings: the version Tend runs, its release line and its one press. Drawn only where Tend's settings open and Tend updates itself; anywhere else it says so.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [UpdatesSection()])', narrow: false },
})
