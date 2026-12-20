import { z } from "zod/v4";

import { lines, part, words } from "../../part";
import { SIGNED } from "./garden.signature";

export const Garden = part({
  name: "Garden",
  description:
    "A garden, named live by its Tendy, that a press opens: put it in any row, card or column. Inside words, in a Text, a Markdown, a page or a Table's cell, a Tendy's id such as t-reed draws the same garden in the sentence.",
  props: z.object({ to: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [on, said, prs])',
      'on = Stack("row", [Text("This PR is on"), Garden("t-reed")])',
      'said = Text("Its review is on t-moss.")',
      'prs = Table("Pull requests", ["Pull request", "Where"], [["#482", "This PR is on t-reed"]], false)',
    ),
    narrow: true,
  },
});
