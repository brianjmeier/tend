import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./comments.signature";

export const Comments = part({
  name: "Comments",
  description:
    "The garden's comment threads and drafts. Put it directly inside Conversation. The pane opens on the named side of the board, or as a sheet when space is tight.",
  props: z.object({ side: z.enum(["left", "right"]) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Conversation("Talk", [Regions(), Comments("right")])])',
    narrow: true,
  },
});
