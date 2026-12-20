import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./busy.signature";

export const BUSY_LINES_MOST = 3;

export const Busy = part({
  name: "Busy",
  description:
    "Something is working, or has not arrived yet, with up to three lines still to come. It does not spin.",
  props: z.object({
    words,
    lines: z.number().int().min(0).max(BUSY_LINES_MOST),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Busy("Reading 340 services", 3), Busy("Waiting for old-mini to answer", 0)])',
    narrow: false,
  },
});
