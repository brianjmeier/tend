import { defineContext } from "tend"
import { createPrMedicsContextDefinition } from "./pr-medics"

// NOT INSTALLED BY DEFAULT. This file only activates if you copy the pr-medics
// directory into a daemon's configured contexts directory — this laptop's, or a
// remote home's ~/.tend/contexts/, where the medics run beside the repo clone.
// Even then, every GitHub mutation refuses until githubMutations is set to
// "enabled" here; the watcher and the default medic diagnosis are read-only
// regardless.
export default defineContext((tend) =>
  createPrMedicsContextDefinition({
    repository: "get-theo-ai/monorepo",
    reviewerPool: ["REDDITARUN", "alanpog"],
    githubMutations: "disabled",
    stateDirectory: tend.stateDirectory("pr-medics"),
  }),
)
