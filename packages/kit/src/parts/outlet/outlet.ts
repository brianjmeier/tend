import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./outlet.signature"

export const Outlet = part({
  name: "Outlet",
  description: "Where the page puts what a frame frames: the gardens in view in their tabs and panes, and Tend's own pages.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Shell([Bar("top", [Path("Where you are")]), Outlet()])])', narrow: false },
})
