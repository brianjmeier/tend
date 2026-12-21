import { z } from "zod/v4";

import { part, wideOnly } from "../../part";
import { SIGNED } from "./secretssection.signature";

export const SecretsSection = part({
  name: "SecretsSection",
  description:
    "The Secrets section of Tend's settings: the secrets already kept, each with where it is kept. Read live, on the Settings page or a garden's board.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: wideOnly("stack", "SecretsSection()"),
});
