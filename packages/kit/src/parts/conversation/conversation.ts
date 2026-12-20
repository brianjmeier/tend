import { z } from "zod/v4";

import { holdsAny, lines, part, words } from "../../part";
import { SIGNED } from "./conversation.signature";

export const Conversation = part({
  name: "Conversation",
  description:
    "The garden in view as one canvas, read live: what it holds sits in its order on a dotted ground that a drag, a wheel or two fingers pan and that ctrl-wheel, a pinch or the corner's zoom out, back to 100 %, zoom in and Fit zoom. The garden's Tendy stands in the canvas's bottom-right corner, not panned or zoomed, and with a dot when something there waits on the person. Pressing it, or S, opens its bubble, the conversation with it: where it stands, what was said, and the one composer, with Tend, New Tendy and Stop in it; pressing it again, or Esc, folds it. The person sizes the bubble with a press that steps through its sizes or by dragging its free edges. Its name is kept for the descriptions that already name it and is not drawn.",
  props: z.object({ name: words, children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [talk])',
      'talk = Conversation("Talk", [Regions()])',
    ),
    narrow: true,
  },
});
