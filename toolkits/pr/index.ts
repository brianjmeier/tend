import { defineToolkit } from "tend"

import { endClaims } from "./claims"
import { BOT_NUDGE_SETTING } from "./landing"
import { SETTINGS } from "./rulings"
import { claimTools } from "./tools/claims"
import { landingTools } from "./tools/landing"
import { readTools } from "./tools/reads"
import { writeTools } from "./tools/writes"

export default defineToolkit({
  id: "pr",
  settings: [...SETTINGS, BOT_NUDGE_SETTING],
  secrets: [],
  tools: { ...readTools, ...writeTools, ...claimTools, ...landingTools },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  ended: (tend, tendy) => endClaims(tend, tendy),
})
