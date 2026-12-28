import { z } from "zod/v4";

import { bothWidths, holdsAny, part } from "../../part";
import { SIGNED } from "./settingspage.signature";

export const SettingsPage = part({
  name: "SettingsPage",
  description:
    "Tend's settings as one page headed Settings: the parts it holds in a column, and each settings section among them named again down the side, a press that scrolls to it. Drawn on the Settings page or a garden's board.",
  props: z.object({ children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    "SettingsPage([gardens, look])",
    'gardens = JobSection("gardens")',
    'look = JobSection("look")',
  ),
});
