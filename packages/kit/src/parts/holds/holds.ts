import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./holds.signature";

export const Holds = part({
  name: "Holds",
  description:
    "What each Tendy in the garden in view holds, read live: the toolkits it holds beyond what its role holds and why, and the listeners that wake it, with each one's last failure; a Tendy that holds only what its role holds and has no listener is left out, and with none left nothing is drawn.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Holds("Held here")])', narrow: true },
});
