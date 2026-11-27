import { z } from "zod/v4"

import { Do } from "../../language"
import { holdsOnly, lines, part, shown, words } from "../../part"
import { Press } from "../press/press"
import { SIGNED } from "./menu.signature"

export const Menu = part({
  name: "Menu",
  description: "A short list of presses to pick one from, beside the press that opened it. Nothing in it is picked for the person. It is open while it is in the description; Esc or pressing outside it does closes.",
  props: z.object({ name: words, closes: Do.ref, children: holdsOnly(Press) }),
  controls: { closes: shown("Close") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [program])',
      'program = Menu("Program", @Do("Close the program menu and change nothing."), [claude, pi, codex])',
      'claude = Press("Claude Code", "terminal", @Do("Run this Tendy on Claude Code from now on."))',
      'pi = Press("Pi", "terminal", @Do("Run this Tendy on Pi from now on."))',
      'codex = Press("Codex", "terminal", @Do("Run this Tendy on Codex from now on."))',
    ),
    narrow: false,
  },
})
