import { z } from "zod/v4";

import { PAGE_TONES } from "../../../../protocol/src/page-look";
import { part, words } from "../../part";
import { SIGNED } from "./badge.signature";

export const TONES = PAGE_TONES;

export const Badge = part({
  name: "Badge",
  description: "One or two words about a thing.",
  props: z.object({ words, tone: z.enum(TONES) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("row", [Badge("Plain", "plain"), Badge("Going", "good"), Badge("Waiting on you", "waits")])',
    narrow: false,
  },
});
