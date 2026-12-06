import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./phonesection.signature"

export const PhoneSection = part({
  name: "PhoneSection",
  description: "The Phone section of Tend's settings: whether a phone reaches each machine, the relay, paired phones and pairing. Read live, and drawn only where Tend's settings open; anywhere else it says so.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [PhoneSection()])', narrow: false },
})
