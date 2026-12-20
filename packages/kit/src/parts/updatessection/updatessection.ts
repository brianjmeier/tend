import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./updatessection.signature";

export const UpdatesSection = part({
  name: "UpdatesSection",
  description:
    "The Updates section of Tend's settings: the version Tend runs, its release line and its one press. Drawn on the Settings page or a garden's board where Tend updates itself.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [UpdatesSection()])', narrow: false },
});
