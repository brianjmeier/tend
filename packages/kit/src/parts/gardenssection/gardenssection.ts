import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./gardenssection.signature";

export const GardensSection = part({
  name: "GardensSection",
  description:
    "The Gardens section of Tend's settings: first the garden Settings was opened for, or on a board the board's own garden, then Home's settings but those of Safety, which has its own section, then every other garden that sets something itself, each listing only what it sets. Read live, on the Settings page or a garden's board.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [GardensSection()])', narrow: false },
});
