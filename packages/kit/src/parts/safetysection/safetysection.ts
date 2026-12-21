import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./safetysection.signature";

export const SafetySection = part({
  name: "SafetySection",
  description:
    "The Safety section of Tend's settings: first, while Home reviews each call and no reviewer is chosen, that Safety is off with the pick that turns it on, then Home's Safety settings, then who is reviewed now. Read live, on the Settings page or a garden's board.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [SafetySection()])', narrow: false },
});
