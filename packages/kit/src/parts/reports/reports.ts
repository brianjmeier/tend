import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./reports.signature";

export const Reports = part({
  name: "Reports",
  description:
    "Under a title, each machine's daemon report: its build, since when it runs, how long its start took and what went wrong since. Read when drawn and again on Read again, never on a timer.",
  props: z.object({ title: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Reports("Health")])', narrow: true },
});
