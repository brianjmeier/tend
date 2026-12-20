import { z } from "zod/v4";

import { holdsAny, lines, part } from "../../part";
import { SIGNED } from "./settingspage.signature";

export const SettingsPage = part({
  name: "SettingsPage",
  description:
    "Tend's settings as one page headed Settings: the parts it holds in a column, and each settings section among them named again down the side, a press that scrolls to it. Drawn on the Settings page or a garden's board.",
  props: z.object({ children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [SettingsPage([secrets, updates])])',
      "secrets = SecretsSection()",
      "updates = UpdatesSection()",
    ),
    narrow: true,
  },
});
