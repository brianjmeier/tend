import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./tendies.signature";

export const Tendies = part({
  name: "Tendies",
  description:
    "Every Tendy working directly inside the garden in view, on a board read live: a column for those that wait on the person, one for those at work and one for those idle, each Tendy a card with its role, its state and a line for each thing that waits on the person. Pressing a card steps into that Tendy's garden. Stacks the columns when narrow. With no Tendy working there it draws nothing.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Tendies("Working here")])',
    narrow: true,
  },
});
