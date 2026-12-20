import { z } from "zod/v4";

import { holdsNamed, lines, part, words } from "../../part";
import { Side } from "../side/side";
import { SIGNED } from "./compare.signature";

export const COMPARE_MAX_SIDES = 4;

export const Compare = part({
  name: "Compare",
  description:
    "Shows 2 to 4 Sides (such as Before and After, or v1 and v2) side by side on wide containers, with a Flip toggle and automatic tabbing on narrow screens.",
  props: z
    .object({ name: words, children: holdsNamed(Side.name) })
    .superRefine((props, context) => {
      if (props.children.length < 2)
        context.addIssue({
          code: "custom",
          message: `a Compare holds at least 2 Sides, and this one holds ${props.children.length}`,
        });
      if (props.children.length > COMPARE_MAX_SIDES)
        context.addIssue({
          code: "custom",
          message: `a Compare holds at most ${COMPARE_MAX_SIDES} Sides, and this one holds ${props.children.length}`,
        });
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [diff])',
      'diff = Compare("Sync architecture", [before, after])',
      'before = Side("Before", "plain", [Diagram("Polling", "flow", [Node("a", "Daemon", ["polls every 5 s"], ["slow", "warn"], "same"), Node("b", "Remote", [], "", "same"), Edge("a", "b", "poll", "solid", "", "same")])])',
      'after = Side("After", "good", [Diagram("Push", "flow", [Node("a", "Daemon", ["fs watcher"], ["live", "good"], "changed"), Node("b", "Remote", ["sealed rpc"], "", "added"), Edge("a", "b", "push batch", "dashed", "", "added")])])',
    ),
    narrow: true,
  },
});
