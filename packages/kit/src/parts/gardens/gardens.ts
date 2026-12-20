import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./gardens.signature";

export const Gardens = part({
  name: "Gardens",
  description:
    "Every garden, as a tree from Home, read live. Each garden directly under Home heads what grows inside it, and a garden folds and unfolds. The garden in view is marked, and one with something waiting on the person carries a mark while it is out of view. Pressing a row steps into that garden, its ⋯ menu holds what the app's tree offers, and a row drags into a pane.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Gardens("Gardens")])', narrow: true },
});
