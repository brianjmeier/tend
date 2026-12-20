import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./settingrow.signature";

export const SettingRow = part({
  name: "SettingRow",
  description:
    "One of a garden's settings under its label, with the control it has, read live: the garden is a garden's id or home, the id the setting's. A press writes it at once, as the person; on a board, a critical setting first asks the person to confirm. A row whose garden is not the board's own names its garden.",
  props: z.object({ garden: words, id: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [SettingRow("home", "gate.safety")])',
    narrow: true,
  },
});
