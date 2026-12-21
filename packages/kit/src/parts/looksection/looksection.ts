import { z } from "zod/v4";

import { part, wideOnly } from "../../part";
import { SIGNED } from "./looksection.signature";

export const LookSection = part({
  name: "LookSection",
  description:
    "The Look and keys section of Tend's settings: the appearance, Home's Tendy over other windows and its keys, the table of keys, and a press that opens the kit. Drawn on the Settings page or a garden's board.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: wideOnly("stack", "LookSection()"),
});
