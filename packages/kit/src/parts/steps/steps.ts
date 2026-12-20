import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./steps.signature";

export const Steps = part({
  name: "Steps",
  description:
    "Back and Forward along what the pane in view has shown, as the back and forward keys walk it. On a phone a Sidebar puts it in the bar that stands where the Sidebar is folded away, beside Gardens and Jump; where each pane draws its own pair it draws nothing.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("row", [Steps()])', narrow: false },
});
