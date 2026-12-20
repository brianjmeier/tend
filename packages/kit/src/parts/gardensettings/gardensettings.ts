import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./gardensettings.signature";

export const GARDEN_SHOWS = ["set here", "all"] as const;

export const GardenSettings = part({
  name: "GardenSettings",
  description:
    "A garden's settings as rows, grouped under Tend and then each toolkit's name, read live: the garden is a garden's id or home. With set here, only the rows the garden holds itself, and one press that lists the rest, which read as Home or as the garden above; with all, every row. Draw set here to show what a garden changes from Home, and all only when every row is asked for.",
  props: z.object({ garden: words, shows: z.enum(GARDEN_SHOWS) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [GardenSettings("home", "all")])',
    narrow: true,
  },
});
