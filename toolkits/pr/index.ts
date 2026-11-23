import { defineToolkit, own } from "tend"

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
  components: {
    "pull-request": [
      { id: "canvas", title: null, area: { column: 1, row: 1, columns: 8, rows: 2 }, component: "canvas", source: own("garden.canvas") },
      { id: "asks", title: "Needs you", area: { column: 9, row: 1, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "conversation", title: null, area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "conversation", source: own("garden.conversation") },
      { id: "landable", title: "May merge", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "bound-list", source: own(`pr.${LANDABLE}`) },
    ],
  },
  ended: async (tend, tendy) => {
    await endClaims(tend, tendy)
    await endReviewing(tend, tendy)
  },
})
