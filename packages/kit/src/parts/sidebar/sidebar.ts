import { z } from "zod/v4";

import { holdsAny, part, wideOnly, words } from "../../part";
import { SIGNED } from "./sidebar.signature";

export const Sidebar = part({
  name: "Sidebar",
  description:
    "A side column, named, holding any part from top to bottom. A Wordmark put in it heads it, in one row with Hide; a Home sits under that row, outside what scrolls, and takes a garden dragged onto it from the Gardens beside it; a Jump is a glyph at the end of Home's line; a Steps shows only in the bar that stands where it is folded away; a Bar sits at its foot. The person can hide it and open it again, which tells no one.",
  props: z.object({ name: words, children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly(
    "stack",
    "side",
    'side = Sidebar("Gardens", [Wordmark("Tend", "sprout", "initial"), Home("Home"), Jump("Jump"), Steps(), Gardens("Gardens"), foot])',
    'foot = Bar("foot", [Open("Settings", "settings", "settings")])',
  ),
});
