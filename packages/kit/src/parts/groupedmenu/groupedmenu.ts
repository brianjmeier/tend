import { z } from "zod/v4"

import { Do } from "../../language"
import { holdsOnly, lines, part, shown, words } from "../../part"
import { MenuCheck } from "../menucheck/menucheck"
import { MenuGroup } from "../menugroup/menugroup"
import { MenuNote } from "../menunote/menunote"
import { Press } from "../press/press"
import { SIGNED } from "./groupedmenu.signature"

export const GroupedMenu = part({
  name: "GroupedMenu",
  description: "A Menu that also holds checked items, notes nobody presses, and groups of them under headings, beside the press that opened it. It is open while it is in the description; Esc or pressing outside it does closes.",
  props: z.object({ name: words, closes: Do.ref, children: holdsOnly(Press, MenuCheck, MenuNote, MenuGroup) }),
  controls: { closes: shown("Close") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [boards])',
      'boards = GroupedMenu("Boards", @Do("Close the boards menu and change nothing."), [shown, Press("Add a board", "plus", @Do("Ask the person which board to add to this garden."))])',
      'shown = MenuGroup("Shown in this garden", [MenuCheck("Reviews", "list", true, @Do("Show the Reviews board in this garden, or put it away, as the person chose.")), MenuCheck("Inbox", "inbox", false, @Do("Show the Inbox board in this garden, or put it away, as the person chose.")), MenuNote("Boards a role carries are shown in every garden it is in.")])',
    ),
    narrow: false,
  },
})
