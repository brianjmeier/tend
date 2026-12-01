import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./settings.signature"

export const Settings = part({
  name: "Settings",
  description: "Under a title, every one of Tend's settings in its tabs: appearance, keys, programs and accounts, machines, the phone, updates, and Home's and each garden's own. Read live, and drawn only where Tend's settings open from Settings in the frame; anywhere else it says so.",
  props: z.object({ title: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Settings("Settings")])', narrow: false },
})
