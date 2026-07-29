import { join } from "node:path"
import { defineContext } from "tend"
import { defaultPiPersonalSubscriptionExtensions } from "../../profiles/pi-personal-subscription/profile"
import { createReviewersContextDefinition } from "./reviewer-context"
import { createReviewWorkspaceProvisioner } from "./review-workspaces"

export default defineContext((tend) => {
  const stateDirectory = tend.stateDirectory("reviewers")
  return createReviewersContextDefinition({
    extensions: defaultPiPersonalSubscriptionExtensions(),
    provisionWorkspace: createReviewWorkspaceProvisioner({
      rootDirectory: join(stateDirectory, "workspaces"),
    }),
    sessionRoot: join(stateDirectory, "sessions"),
  })
})
