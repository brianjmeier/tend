import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./machines.signature";

export const SHOWN_AS = ["line", "list"] as const;

export const Machines = part({
  name: "Machines",
  description:
    "The machines Tendies run on and whether each is in reach, as one line or as a list. Read live.",
  props: z.object({ as: z.enum(SHOWN_AS) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Machines("line"), Machines("list")])',
    narrow: true,
  },
});
