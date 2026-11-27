import { z } from "zod/v4"

import { Do } from "../../language"
import { holdsOnly, lines, part, words } from "../../part"
import { Press } from "../press/press"
import { SIGNED } from "./menu.signature"

export const Menu = part({
  name: "Menu",
  description: "A short list of presses to pick one from, beside the press that opened it. Nothing in it is picked for the person. It is open while it is in the description; Esc or pressing outside it does closes.",
  props: z.object({ name: words, closes: Do.ref, children: holdsOnly(Press) }),
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [program])',
      'program = Menu("Program", @Do("close"), [claude, pi, codex])',
      'claude = Press("Claude Code", "terminal", @Do("claude code"))',
      'pi = Press("Pi", "terminal", @Do("pi"))',
      'codex = Press("Codex", "terminal", @Do("codex"))',
    ),
    narrow: false,
  },
})
