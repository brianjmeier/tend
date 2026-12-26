import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./talks.signature";

export const Talks = part({
  name: "Talks",
  description:
    "Where Tend opens on a phone: what needs the person first, then every Tendy they can talk to, the one that moved last on top, each with its face, its last words and how many questions of its own are open. A Tendy they left an unsent message with says so in its place. Pressing one opens its TalkPage. The bar at its foot, where Home's Tendy stands, opens the talk with Home. It tells no Tendy.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Talks("Conversations")])',
    narrow: true,
  },
});
