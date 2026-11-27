import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./page.signature"

export const Page = part({
  name: "Page",
  description: "What the Tendy of the garden in view drew into one region of its garden, named by that region and read live: a page in Markdown or HTML, a page whose own scripts run, or a drawn view. The person comments on the page: comment mode on M, a thread on any part of it or on the page as a whole, and the comments sent to its Tendy.",
  props: z.object({ region: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Page("canvas")])', narrow: true },
})
