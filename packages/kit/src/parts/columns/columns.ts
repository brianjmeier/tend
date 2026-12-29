import { z } from "zod/v4";

import { bothWidths, part, words } from "../../part";
import { SIGNED } from "./columns.signature";

export const Columns = part({
  name: "Columns",
  description:
    "The rows a toolkit publishes for one region of the garden in view, drawn as cards in the groups the toolkit gives, read live: each group a column with its name and how many cards it holds, and the group the toolkit says waits on the person a band above the columns. A card says its reference, its title, its line of facts, a word on it, its address, its tags, its progress and the presses the toolkit offers on it. Swipe between columns on phones. In other narrow views the columns stack.",
  props: z.object({ region: words }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths("stack", 'Columns("databases")'),
});
