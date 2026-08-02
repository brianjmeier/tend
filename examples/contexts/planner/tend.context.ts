import { join } from "node:path"
import { defineContext } from "tend"
import { createSimulatedLinearAssignmentFeed } from "./assignment-feed"
import { createPlannerContextDefinition } from "./planner"

export default defineContext((tend) =>
  createPlannerContextDefinition({
    // SIMULATED on purpose: a JSON file standing where Linear's API would.
    // Editing state/planner/assignments.json is this example's "a ticket was
    // assigned to you"; the seam it feeds is exactly the one a real
    // integration would.
    feed: createSimulatedLinearAssignmentFeed({
      path: join(tend.stateDirectory("planner"), "assignments.json"),
    }),
    // A planning session is a plain login shell here, like the starter's; a
    // real planner would launch its agent of choice with the ticket in the
    // opening prompt.
    launch: () => ({ executable: "/usr/bin/env", args: ["bash", "-l"] }),
  }),
)
