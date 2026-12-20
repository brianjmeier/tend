import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, part, words } from "../../part";
import { SIGNED } from "./press.signature";

export const GLYPHS = [
  "plus",
  "check",
  "x",
  "search",
  "settings",
  "home",
  "leaf",
  "sprout",
  "play",
  "pencil",
  "folder",
  "file",
  "external",
  "archive",
  "retry",
  "health",
  "terminal",
  "users",
  "list",
  "clock",
  "inbox",
  "undo",
] as const;

export type Glyph = (typeof GLYPHS)[number];

export const Press = part({
  name: "Press",
  description:
    "Something to press: a glyph beside a word, never one without the other.",
  props: z.object({ word: words, glyph: z.enum(GLYPHS), does: Do.ref }),
  controls: { does: namedBy("word") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("row", [Press("Open", "plus", @Do("Open a new garden beside this one.")), Press("Settings", "settings", @Do("Open Settings."))])',
    narrow: false,
  },
});
