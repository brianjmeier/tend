import { z } from "zod/v4";

import { part, wideOnly, words } from "../../part";
import { SIGNED } from "./label.signature";

export const Label = part({
  name: "Label",
  description: "A small name over a run of things.",
  props: z.object({ words }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly("stack", 'Label("Resting")'),
});
