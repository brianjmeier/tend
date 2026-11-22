import { defineToolkit } from "tend"

import { endClaims } from "./claims"
import { BOT_NUDGE_SETTING } from "./landing"
import { NUDGE_AFTER_SETTING } from "./nudge"
import { SETTINGS } from "./rulings"
import { claimTools } from "./tools/claims"
import { landingTools } from "./tools/landing"
import { readTools } from "./tools/reads"
import { writeTools } from "./tools/writes"
import { watching } from "./watch"

export default defineToolkit({
  id: "pr",
  settings: [...SETTINGS, BOT_NUDGE_SETTING, NUDGE_AFTER_SETTING],
  secrets: [],
  tools: { ...readTools, ...writeTools, ...claimTools, ...landingTools },
  listens: [watching],
  publishes: {},
  base: false,
  supervises: null,
  ended: (tend, tendy) => endClaims(tend, tendy),
})
