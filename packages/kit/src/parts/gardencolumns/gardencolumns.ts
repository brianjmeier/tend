import { z } from "zod/v4";

import { bothWidths, part, words } from "../../part";
import { SIGNED } from "./gardencolumns.signature";

export const GardenColumns = part({
  name: "GardenColumns",
  description:
    "The gardens a toolkit lists for one region of the garden in view, in the groups the toolkit gives, read live: each group a column with its name and how many it holds. A row is drawn as the garden it opens, with its Tendy, what it does now and what waits on the person; a draft can be begun there, and one that ended is drawn at rest, as is a row that opens none. Under it stand the row's word, its address by the row's reference, and the presses the toolkit offers. A row that opens none and is titled as its press is drawn as that press alone, over the others and not counted: give one to make a new garden. Swipe between columns on phones. In other narrow views the columns stack.",
  props: z.object({ region: words }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths("stack", 'GardenColumns("databases")'),
});
