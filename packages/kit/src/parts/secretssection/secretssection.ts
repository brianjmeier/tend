import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./secretssection.signature"

export const SecretsSection = part({
  name: "SecretsSection",
  description: "The Secrets section of Tend's settings: the secrets already kept, each with where it is kept. Read live, and drawn only where Tend's settings open; anywhere else it says so.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [SecretsSection()])', narrow: false },
})
