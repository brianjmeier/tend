import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./page.signature";

export const Page = part({
  name: "Page",
  description:
    "What the Tendy of the garden in view drew into one region of its garden, named by that region and read live: a page in Markdown or HTML, a page whose own scripts run, or a drawn view. The person selects the page, a block of it or a spot on it and comments there; the comments go to its Tendy with one Send.",
  props: z.object({ region: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])',
    narrow: true,
  },
});
