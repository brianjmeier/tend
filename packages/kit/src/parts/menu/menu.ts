import { z } from "zod/v4";

import { Do } from "../../language";
import { holdsOnly, lines, part, shown, words } from "../../part";
import { MenuCheck } from "../menucheck/menucheck";
import { MenuGroup } from "../menugroup/menugroup";
import { MenuNote } from "../menunote/menunote";
import { Press } from "../press/press";
import { SIGNED } from "./menu.signature";

export const Menu = part({
  name: "Menu",
  description:
    "A short list beside the press that opened it: presses to pick one from, checked items, notes nobody presses, and groups of them under headings. Nothing in it is picked for the person. It is open while it is in the description; Esc or pressing outside it does closes.",
  props: z.object({
    name: words,
    closes: Do.ref,
    children: holdsOnly(Press, MenuCheck, MenuNote, MenuGroup),
  }),
  controls: { closes: shown("Close") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [program])',
      'program = Menu("Program", @Do("Close the program menu and change nothing."), [claude, pi, opencode])',
      'claude = Press("Claude Code", "terminal", @Do("Run this Tendy on Claude Code from now on."))',
      'pi = Press("Pi", "terminal", @Do("Run this Tendy on Pi from now on."))',
      'opencode = Press("OpenCode", "terminal", @Do("Run this Tendy on OpenCode from now on."))',
    ),
    narrow: false,
  },
});
