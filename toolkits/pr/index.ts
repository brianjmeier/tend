import { defineToolkit } from "tend"

import { landable, LANDABLE } from "./bar"
import { endClaims } from "./claims"
import { BOT_NUDGE_SETTING } from "./landing"
import { NUDGE_AFTER_SETTING } from "./nudge"
import { endReviewing, reviewerPart, startReviewer } from "./reviewing"
import { SETTINGS } from "./rulings"
import { claimTools } from "./tools/claims"
import { landingTools } from "./tools/landing"
import { readTools } from "./tools/reads"
import { writeTools } from "./tools/writes"
import { watching } from "./watch"

const LANDABLE_EVERY_MS = 60_000

export default defineToolkit({
  id: "pr",
  name: "Pull requests",
  settings: [...SETTINGS, BOT_NUDGE_SETTING, NUDGE_AFTER_SETTING],
  secrets: [],
  tools: { ...readTools, ...writeTools, ...claimTools, ...landingTools, startReviewer },
  listens: [watching],
  publishes: { [LANDABLE]: { shape: "list", every: LANDABLE_EVERY_MS, read: landable } },
  base: false,
  supervises: null,
  parts: { reviewer: reviewerPart },
  ended: async (tend, tendy) => {
    await endClaims(tend, tendy)
    await endReviewing(tend, tendy)
  },
})
