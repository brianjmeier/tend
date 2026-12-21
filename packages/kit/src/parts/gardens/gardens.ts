import { z } from "zod/v4";

import { bothWidths, part, words } from "../../part";
import { SIGNED } from "./gardens.signature";

export const Gardens = part({
  name: "Gardens",
  description:
    "Every garden under Home, as a tree, read live. Home itself is not a row of it. Each garden directly under Home heads what grows inside it, and a garden folds and unfolds. The garden in view is marked, and one with something waiting on the person carries a mark while it is out of view. Pressing a row steps into that garden, its ⋯ menu holds what the app's tree offers, and a row drags into a pane. The gardens snoozed in any machine's Backyard wait on one shelf under the tree, soonest wake first, which stays in sight while the tree scrolls: the shelf folds, its ⋯ menu holds what each Backyard offers, and a garden dragged onto it is snoozed.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths("stack", 'Gardens("Gardens")'),
});
