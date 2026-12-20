import { z } from "zod/v4";

import { lines, part, words } from "../../part";
import { SIGNED } from "./cited.signature";

export const Cited = part({
  name: "Cited",
  description:
    "Your own words, in Markdown, written against the Facts named by their ids: Tend keeps the words as you wrote them and marks them as possibly stale, saying what changed, once a cited Fact's value differs from the one it had when you wrote them.",
  props: z.object({
    id: words,
    facts: z
      .array(words)
      .min(1, "Cited names at least one Fact it was written against"),
    text: words,
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [release, summary])',
      'release = Fact("release", "Release", "shop.change", "change=41", "state")',
      'summary = Cited("summary", ["release"], "The release waits on its checks.")',
    ),
    narrow: false,
  },
});
