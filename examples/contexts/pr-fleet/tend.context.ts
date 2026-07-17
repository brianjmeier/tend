import { defineContext } from "tend"
import { createPrFleetContextDefinition } from "./pr-fleet"

// NOT INSTALLED BY DEFAULT. This file only activates if you copy the pr-fleet
// directory into your configured contexts directory. Even then, every GitHub
// mutation refuses until githubMutations is set to "enabled" here.
export default defineContext(
  createPrFleetContextDefinition({
    repository: "get-theo-ai/monorepo",
    reviewerPool: ["REDDITARUN", "alanpog"],
    githubMutations: "disabled",
  }),
)
