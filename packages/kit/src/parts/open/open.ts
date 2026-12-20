import { z } from "zod/v4";

import { part, words } from "../../part";
import { GLYPHS } from "../press/press";
import { SIGNED } from "./open.signature";

export const PAGES = ["home", "settings", "kit", "health", "archive"] as const;

export const Open = part({
  name: "Open",
  description:
    "A press that opens one of Tend's own pages in the frame: Home, Settings, the kit, Health or the archive. It tells no Tendy.",
  props: z.object({ word: words, glyph: z.enum(GLYPHS), page: z.enum(PAGES) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("row", [Open("Home", "home", "home"), Open("Settings", "settings", "settings"), Open("The kit", "list", "kit")])',
    narrow: false,
  },
});
