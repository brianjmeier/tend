import { z } from "zod/v4";

import { holdsAny, lines, part } from "../../part";
import { SIGNED } from "./split.signature";

export const SPLIT_RATIOS = ["equal", "wide-left", "wide-right"] as const;

export type SplitRatio = (typeof SPLIT_RATIOS)[number];

export const Split = part({
  name: "Split",
  description:
    'Places 2 or 3 children side by side ("equal", "wide-left" or "wide-right") on wide containers and stacks them cleanly when narrow.',
  props: z
    .object({ ratio: z.enum(SPLIT_RATIOS), children: holdsAny })
    .superRefine((props, context) => {
      if (props.children.length < 2 || props.children.length > 3) {
        context.addIssue({
          code: "custom",
          message: `Split holds 2 or 3 children, and this one holds ${props.children.length}`,
        });
      }
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [Split("wide-left", [flow, code])])',
      'flow = Diagram("Flush", "flow", [Node("q", "Queue", ["50 ms batch"], "", "same"), Node("r", "RPC", [], "", "same"), Edge("q", "r", "send", "solid", "", "same")])',
      'code = Code("Flush loop", "pseudocode", ["batch = queue.take(50ms)", "rpc.send(batch)"], [[1, "Batches rapid writes.", "plain"]])',
    ),
    narrow: true,
  },
});
