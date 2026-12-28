import { z } from "zod/v4";

import { bothWidths, part, words } from "../../part";
import { SIGNED } from "./tendies.signature";

export const Tendies = part({
  name: "Tendies",
  description:
    "Every Tendy working directly inside the garden in view, on a board read live: a column for those that wait on the person, one for those at work, one for those idle and one for drafts that wait to begin, each Tendy a card with its role, its state and a line for each thing that waits on the person. Pressing a card steps into that Tendy's garden. Stacks the columns when narrow. With no Tendy working there it draws nothing.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths("stack", 'Tendies("Working here")'),
});
