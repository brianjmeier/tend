import { z } from "zod/v4";

import { holdsOnly, lines, part, words } from "../../part";
import { MenuCheck } from "../menucheck/menucheck";
import { MenuNote } from "../menunote/menunote";
import { Press } from "../press/press";
import { SIGNED } from "./menugroup.signature";

export const MenuGroup = part({
  name: "MenuGroup",
  description: "Items of a Menu under a heading that names them.",
  props: z.object({
    name: words,
    children: holdsOnly(Press, MenuCheck, MenuNote),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [carry])',
      'carry = Menu("Carry", @Do("Close the carrying menu and change nothing."), [reviewer, builder])',
      'reviewer = MenuGroup("Reviewer", [MenuCheck("Shop tools", "terminal", true, @Do("Carry the shop tools with reviewers, or stop, as the person chose."))])',
      'builder = MenuGroup("Builder", [MenuCheck("Shop tools", "terminal", false, @Do("Carry the shop tools with builders, or stop, as the person chose.")), MenuNote("Builders carry nothing else yet.")])',
    ),
    narrow: false,
  },
});
