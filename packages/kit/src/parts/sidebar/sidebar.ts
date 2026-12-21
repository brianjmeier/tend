import { z } from "zod/v4";

import { holdsAny, lines, part, words } from "../../part";
import { SIGNED } from "./sidebar.signature";

export const Sidebar = part({
  name: "Sidebar",
  description:
    "A side column, named, holding any part from top to bottom. A Wordmark put in it heads it, in one row with Hide; an Open of Home sits under that row as Home's own place, with Tendy's face and how many Tendies wait on the person, and a garden dragged onto it asks to grow at the top level; a Jump sits under that, the column's width; a Steps shows only in the bar that stands where it is folded away; a Bar sits at its foot. The person can hide it and open it again, which tells no one.",
  props: z.object({ name: words, children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [side])',
      'side = Sidebar("Gardens", [Wordmark("Tend", "sprout", "initial"), Open("Home", "home", "home"), Jump("Jump"), Steps(), Gardens("Gardens"), foot])',
      'foot = Bar("foot", [Open("Settings", "settings", "settings")])',
    ),
    narrow: false,
  },
});
