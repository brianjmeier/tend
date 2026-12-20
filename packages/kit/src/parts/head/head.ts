import { z } from "zod/v4";

import { holdsAny, part } from "../../part";
import { SIGNED } from "./head.signature";

export const Head = part({
  name: "Head",
  description:
    "The garden in view as one strip under its tab, read live: Out, the gardens around it, its name, its Tendy and role, and the machine it runs on. Holds any part, drawn at the strip's end before one cluster: the repository as a chip that opens its picker, Open terminal, and More, which holds each More put in the Head (its count of what waits on the person shows on More), Rename, Start over and Archive. A garden whose description names no Head gets one drawn first.",
  props: z.object({ children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Head([Open("Settings", "settings", "settings")])])',
    narrow: true,
  },
});
