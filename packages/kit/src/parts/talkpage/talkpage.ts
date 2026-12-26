import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./talkpage.signature";

export const TalkPage = part({
  name: "TalkPage",
  description:
    "One Tendy's page on a phone: the talk with it, under one line that says how its work stands. Pressing the line opens its board over the talk. The faces of at most five Tendies stand in the bar above, and a face or a sideways swipe goes to that Tendy's page. It tells no Tendy.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [TalkPage("Board")])', narrow: true },
});
