import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./signinssection.signature"

export const SignInsSection = part({
  name: "SignInsSection",
  description: "The Sign-ins section of Tend's settings: the accounts each program signs in with, on every machine, with their sign-in panels. Read live, and drawn only where Tend's settings open; anywhere else it says so.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [SignInsSection()])', narrow: false },
})
