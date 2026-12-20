import { z } from "zod/v4";

import { holdsOnly, lines, part, words } from "../../part";
import { Press } from "../press/press";
import { SIGNED } from "./banner.signature";

export const BANNER_KINDS = ["reach", "limit", "update", "refused"] as const;

export const Banner = part({
  name: "Banner",
  description:
    "A notice across the top of something: out of reach, a limit with time left, an update, or a refusal with its reason. It holds the presses that answer it, or none.",
  props: z.object({
    words,
    says: words,
    kind: z.enum(BANNER_KINDS),
    children: holdsOnly(Press),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [reach, limit, update, refused])',
      'reach = Banner("old-mini is out of reach", "Nothing was running there.", "reach", [])',
      'limit = Banner("Claude Code is at its limit", "Back in 2 h 10 min. Tendies on it wait.", "limit", [])',
      'update = Banner("An update is ready", "Nothing running gets interrupted.", "update", [Press("Restart to update", "retry", @Do("Restart Tend now to install the update.")), Press("Later", "x", @Do("Remind the person about the update tomorrow morning."))])',
      'refused = Banner("Thistle refused a command", "It would have deleted a folder outside the repository.", "refused", [])',
    ),
    narrow: true,
  },
});
