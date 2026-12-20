import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./archived.signature";

export const Archived = part({
  name: "Archived",
  description:
    "Under a title, the Tendies that were archived, newest first and searched by name or why they ended. Each one can be read, restored when its earlier life was kept, or deleted forever, and all of them cleared at once. Read live.",
  props: z.object({ title: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Archived("Archive")])',
    narrow: true,
  },
});
