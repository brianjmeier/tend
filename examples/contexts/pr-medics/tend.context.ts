import { defineContext } from "tend"
import { createPrMedicsContextDefinition } from "./pr-medics"

// NOT INSTALLED BY DEFAULT. This file only activates if you copy the
// pr-medics directory into your configured contexts directory. Even then,
// every GitHub mutation refuses until githubMutations is set to "enabled"
// here; the watcher and the default medic diagnosis are read-only regardless.
export default defineContext(
  createPrMedicsContextDefinition({
    repository: "get-theo-ai/monorepo",
    host: "dev-brian",
    reviewerPool: ["REDDITARUN", "alanpog"],
    githubMutations: "disabled",
  }),
)
