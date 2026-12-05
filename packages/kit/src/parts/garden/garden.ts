import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./garden.signature"

export const Garden = part({
  name: "Garden",
  description: "A garden, named live by its Tendy, that a press opens: put it in any row, card or column. Inside words, in a Text, a Markdown, a page or a Table's cell, a Tendy's id such as t-reed draws the same garden in the sentence.",
  props: z.object({ to: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("row", [Text("This PR is on"), Garden("t-reed")])', narrow: false },
})
