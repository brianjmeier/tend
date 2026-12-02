import { defineTool, defineToolkit, fill, own } from "tend"

import { afters } from "./afters"
import { landable, LANDABLE } from "./bar"
import { endClaims } from "./claims"
import { endHoldings } from "./holder"
import { BOT_NUDGE_SETTING } from "./landing"
import { PULL_REQUESTS } from "./left"
import { BOT_ASK_SETTING, NUDGE_AFTER_SETTING } from "./nudge"
import { orphans } from "./orphans"
import { endReading, judgeOf, judgeTool, READ_SAYS, readerLife, READING_SKILL, readOf, unreadOf, unreadTool } from "./reading"
import { REVIEWERS_SETTING } from "./reviewers"
import { endReviewing, reviewerPart, startReviewer } from "./reviewing"
import { SETTINGS } from "./rulings"
import { claimTools } from "./tools/claims"
import { holdingTools } from "./tools/holding"
import { landingTools } from "./tools/landing"
import { PR } from "./tools/answers"
import { readTools } from "./tools/reads"
import { trainTools } from "./tools/train"
import { placing, TRAIN, TRAIN_EVERY_MS, TRAIN_SOURCE, trainGraph } from "./train-graph"
import { writeTools } from "./tools/writes"
import { watching } from "./watch"

const LANDABLE_EVERY_MS = 60_000

export default defineToolkit({
  id: "pr",
  name: PULL_REQUESTS,
  settings: [...SETTINGS, BOT_ASK_SETTING, BOT_NUDGE_SETTING, NUDGE_AFTER_SETTING, REVIEWERS_SETTING],
  secrets: [],
  tools: {
    ...readTools,
    ...writeTools,
    ...claimTools,
    ...holdingTools,
    ...landingTools,
    ...trainTools,
    startReviewer,
    read: defineTool({ says: READ_SAYS, input: { ...PR, head: "string", unread: { type: "array", items: "string" } }, onlyReads: false, call: (tend, input) => readOf(tend, input) }),
    unread: unreadTool,
    judge: judgeTool,
  },
  listens: [watching, orphans, afters, placing],
  publishes: { [LANDABLE]: { shape: "list", every: LANDABLE_EVERY_MS, read: landable }, [TRAIN]: { shape: "graph", every: TRAIN_EVERY_MS, params: [], read: trainGraph } },
  base: false,
  supervises: null,
  parts: {
    reviewer: reviewerPart,
    reader: {
      tools: {},
      fills: { "pr.unread": fill(unreadTool, (tend, _input, owner) => unreadOf(tend, owner)), "pr.judge": fill(judgeTool, (tend, input, owner) => judgeOf(tend, input, owner)) },
      listens: [readerLife],
      skills: [READING_SKILL],
      owes: null,
    },
  },
  skills: [],
  components: {
    "pull-request": {
      params: [],
      regions: [
        { id: "canvas", title: null, area: { column: 1, row: 1, columns: 8, rows: 2 }, component: "canvas", source: own("garden.canvas") },
        { id: "asks", title: "Needs you", area: { column: 9, row: 1, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
        { id: "conversation", title: null, area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "conversation", source: own("garden.conversation") },
        { id: "landable", title: "Pull requests", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "bound-list", source: own(`pr.${LANDABLE}`) },
        // shortcut: the board and pr toolkits bind databases.leases themselves, so they load only beside the databases toolkit and a board locked before this keeps no Databases region; upgrade when a toolkit can declare a region for the gardens that hold its rows.
        { id: "databases", title: "Databases", area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "bound-list", source: own("databases.leases") },
      ],
    },
    [TRAIN]: { params: [], regions: [{ id: TRAIN, title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-graph", source: own(TRAIN_SOURCE) }] },
  },
  ended: async (tend, ending) => {
    const tendy = ending.tendy
    await endClaims(tend, tendy)
    await endHoldings(tend, ending)
    await endReviewing(tend, tendy)
    await endReading(tend, tendy)
  },
})
