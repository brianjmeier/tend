import { z } from "zod/v4";

import { holdsOnly, lines, part, words } from "../../part";
import { Tab } from "../tab/tab";
import { SIGNED } from "./tabs.signature";

export const Tabs = part({
  name: "Tabs",
  description:
    "Several panes in one place, one shown at a time. The name says what they are panes of.",
  props: z.object({ name: words, children: holdsOnly(Tab) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [Tabs("Settings", [appearance, keyboard, machines])])',
      'appearance = Tab("Appearance", [Text("How the app looks.")])',
      'keyboard = Tab("Keyboard", [Text("Which keys do what.")])',
      'machines = Tab("Machines", [Card([Title("old-mini"), Badge("Out of reach", "plain")])])',
    ),
    narrow: true,
  },
});
