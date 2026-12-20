import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./plots.signature";

export const PLOTS_AS = ["cards", "rows"] as const;

export const Plots = part({
  name: "Plots",
  description:
    "Every garden growing directly inside the garden in view, each as a Plot with a line for each thing inside it that waits on the person, read live. It starts as cards or as rows, and the person switches between the two; that tells nobody.",
  props: z.object({ name: words, as: z.enum(PLOTS_AS) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Plots("Growing here", "cards")])',
    narrow: true,
  },
});
