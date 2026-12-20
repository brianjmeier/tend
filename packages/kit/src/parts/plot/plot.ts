import { z } from "zod/v4";

import { holdsOnly, lines, part, words } from "../../part";
import { Tie } from "../tie/tie";
import { SIGNED } from "./plot.signature";

export const Plot = part({
  name: "Plot",
  description:
    "A garden seen from its parent, named by its Tendy: who tends it, how long it has grown, where, and each thing inside it that waits on the person. Pressing it steps in. Read live.",
  props: z.object({ tendy: words, children: holdsOnly(Tie) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [gardens])',
      'gardens = Section("Growing here", "cards", [moss, fern, gone])',
      'moss = Plot("t-moss", [Tie("waits for the rate limiter to land", "t-reed")])',
      'fern = Plot("t-fern", [])',
      'gone = Plot("t-nobody", [])',
    ),
    narrow: true,
  },
});
