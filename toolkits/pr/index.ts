import { BOARD_COMPONENTS, defineToolkit, KNOWN_BY, own } from "tend";

import { afters } from "./afters";
import { endReviews } from "./agreeing";
import { endClaims } from "./claims";
import { dismissalsHere } from "./dismissals";
import { farTools } from "./far";
import { farChecks } from "./far-checks";
import { KNOWN_BY_EVERY_MS, KNOWN_BY_SOURCE, knownBy } from "./known-by";
import { endTendings } from "./tender";
import { BOT_NUDGE_SETTING } from "./landing";
import { PULL_REQUESTS } from "./left";
import { BOT_ASK_SETTING, NUDGE_AFTER_SETTING } from "./nudge";
import { orphans } from "./orphans";
import { PULL_WORD, pullDetail, pullWord } from "./word";
import { endOpenPulls, readingOpen } from "./open-pulls";
import { landable, PIPELINE, PIPELINE_EVERY_MS, pipeline } from "./pipeline";
import { endReading, readingTools } from "./reading";
import { assignReview, endReviewing, reviewed } from "./reviewing";
import { SETTINGS } from "./rulings";
import { agreementTools } from "./tools/agreement";
import { claimTools } from "./tools/claims";
import { tendingTools } from "./tools/tending";
import { landingTools } from "./tools/landing";
import { readTools } from "./tools/reads";
import { trainTools } from "./tools/train";
import {
  placing,
  TRAIN,
  TRAIN_EVERY_MS,
  TRAIN_SOURCE,
  trainGraph,
} from "./train-graph";
import { writeTools } from "./tools/writes";
import { watching } from "./watch";

export default defineToolkit({
  id: "pr",
  name: PULL_REQUESTS,
  jobs: [],
  needs:
    "Carried by the head of a garden that reviews or lands pull requests, beside github; the garden needs a repository on GitHub and Automations on, and Fixers start as the role fixer.",
  settings: [
    ...SETTINGS,
    BOT_ASK_SETTING,
    BOT_NUDGE_SETTING,
    NUDGE_AFTER_SETTING,
  ],
  secrets: [],
  tools: {
    ...readTools,
    ...writeTools,
    ...claimTools,
    ...tendingTools,
    ...landingTools,
    ...agreementTools,
    ...trainTools,
    ...farTools,
    dismissalsHere,
    assignReview,
    reviewed,
    ...readingTools,
  },
  listens: [watching, readingOpen, orphans, afters, placing, farChecks],
  words: { pull: { pattern: PULL_WORD, read: pullWord, detail: pullDetail } },
  publishes: {
    [PIPELINE]: { shape: "list", every: PIPELINE_EVERY_MS, read: pipeline },
    landable: {
      shape: "list",
      every: PIPELINE_EVERY_MS,
      params: [],
      read: landable,
    },
    [TRAIN]: {
      shape: "graph",
      every: TRAIN_EVERY_MS,
      params: [],
      read: trainGraph,
    },
    [KNOWN_BY_SOURCE]: {
      shape: KNOWN_BY,
      every: KNOWN_BY_EVERY_MS,
      read: knownBy,
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {
    "pull-request": {
      params: [],
      regions: [
        ...BOARD_COMPONENTS.garden,
        {
          id: PIPELINE,
          title: "Pull requests",
          component: "bound-columns",
          source: own(`pr.${PIPELINE}`),
        },
      ],
    },
    [TRAIN]: {
      params: [],
      regions: [
        {
          id: TRAIN,
          title: null,
          component: "bound-graph",
          source: own(TRAIN_SOURCE),
        },
      ],
    },
  },
  results: [],
  ended: async (tend, ending) => {
    const tendy = ending.tendy;
    await endClaims(tend, tendy);
    await endTendings(tend, ending);
    await endReviewing(tend, tendy);
    await endReading(tend, tendy);
    await endOpenPulls(tend, tendy);
    await endReviews(tend, tendy);
  },
});
