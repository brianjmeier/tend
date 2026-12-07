import { defineTool, defineToolkit, fill, own } from "tend"

import { afters } from "./afters"
import { endClaims } from "./claims"
import { endHoldings } from "./holder"
import { BOT_NUDGE_SETTING } from "./landing"
import { PULL_REQUESTS } from "./left"
import { BOT_ASK_SETTING, NUDGE_AFTER_SETTING } from "./nudge"
import { orphans } from "./orphans"
import { PIPELINE, pipeline } from "./pipeline"
import { endReading, judgeOf, judgeTool, READ_SAYS, readerLife, READING_SKILL, readOf, unreadOf, unreadTool } from "./reading"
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

const PIPELINE_EVERY_MS = 60_000

export default defineToolkit({
  id: "pr",
  name: PULL_REQUESTS,
  settings: [...SETTINGS, BOT_ASK_SETTING, BOT_NUDGE_SETTING, NUDGE_AFTER_SETTING],
  secrets: [],
  tools: {
    ...readTools,
    ...writeTools,
    ...claimTools,
    ...holdingTools,
    ...landingTools,
    ...trainTools,
    startReviewer,
    read: defineTool({ says: READ_SAYS, input: { ...PR, head: "string", unread: { type: "array", items: "string" }, readAsNothing: { type: "array", items: "string" } }, onlyReads: false, call: (tend, input) => readOf(tend, input) }),
    unread: unreadTool,
    judge: judgeTool,
  },
  listens: [watching, orphans, afters, placing],
  publishes: { [PIPELINE]: { shape: "list", every: PIPELINE_EVERY_MS, read: pipeline }, [TRAIN]: { shape: "graph", every: TRAIN_EVERY_MS, params: [], read: trainGraph } },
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
        { id: "canvas", title: null, component: "canvas", source: own("garden.canvas") },
        { id: "asks", title: "Needs you", component: "needs-you", source: own("garden.asks") },
        { id: "conversation", title: null, component: "conversation", source: own("garden.conversation") },
        { id: PIPELINE, title: "Pull requests", component: "bound-columns", source: own(`pr.${PIPELINE}`) },
        // shortcut: the board and pr toolkits bind databases.leases themselves, so they load only beside the databases toolkit and a board locked before this keeps no Databases region; upgrade when a toolkit can declare a region for the gardens that hold its rows.
        { id: "databases", title: "Databases", component: "bound-list", source: own("databases.leases") },
      ],
    },
    [TRAIN]: { params: [], regions: [{ id: TRAIN, title: null, component: "bound-graph", source: own(TRAIN_SOURCE) }] },
  },
  ended: async (tend, ending) => {
    const tendy = ending.tendy
    await endClaims(tend, tendy)
    await endHoldings(tend, ending)
    await endReviewing(tend, tendy)
    await endReading(tend, tendy)
  },
})
