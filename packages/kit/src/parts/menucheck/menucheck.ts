import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, part, sets, words } from "../../part";
import { GLYPHS } from "../press/press";
import { SIGNED } from "./menucheck.signature";

export const MenuCheck = part({
  name: "MenuCheck",
  description:
    "An item in a Menu that is checked or not, a glyph beside its word. Pressing it hands on the other side.",
  props: z.object({
    word: words,
    glyph: z.enum(GLYPHS),
    checked: z.boolean(),
    does: Do.ref,
  }),
  controls: { does: sets(namedBy("word"), "on or off") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Menu("Boards", @Do("Close the boards menu and change nothing."), [MenuCheck("Reviews", "list", true, @Do("Show the Reviews board in this garden, or put it away, as the person chose.")), MenuCheck("Inbox", "inbox", false, @Do("Show the Inbox board in this garden, or put it away, as the person chose."))])])',
    narrow: false,
  },
});
