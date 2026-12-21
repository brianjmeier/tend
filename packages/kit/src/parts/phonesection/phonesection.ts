import { z } from "zod/v4";

import { part, wideOnly } from "../../part";
import { SIGNED } from "./phonesection.signature";

export const PhoneSection = part({
  name: "PhoneSection",
  description:
    "The Phone section of Tend's settings: whether a phone reaches each machine, the relay, paired phones and pairing, asked of each machine every second only while it is on screen. Read live, on the Settings page or a garden's board.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: wideOnly("stack", "PhoneSection()"),
});
