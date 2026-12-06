import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./gardenssection.signature"

export const GardensSection = part({
  name: "GardensSection",
  description: "The Gardens section of Tend's settings: Home's settings whole and Safety's reviewers, then the garden Settings was opened for, listing what it sets itself. Read live, and drawn only where Tend's settings open; anywhere else it says so.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [GardensSection()])', narrow: false },
})
