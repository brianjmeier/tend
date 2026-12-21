import { z } from "zod/v4";

import { part, wideOnly } from "../../part";
import { SIGNED } from "./theme.signature";

export const Theme = part({
  name: "Theme",
  description:
    "A press that turns the window dark when it is light, and light when it is dark.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: wideOnly("row", "Theme()"),
});
