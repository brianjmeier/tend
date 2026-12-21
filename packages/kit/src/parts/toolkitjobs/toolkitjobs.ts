import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./toolkitjobs.signature";

export const ToolkitJobs = part({
  name: "ToolkitJobs",
  description:
    "A JobSection for every job a toolkit declares, in the order Home's settings list them, read live. Drawn on the Settings page or a garden's board.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [ToolkitJobs()])', narrow: false },
});
