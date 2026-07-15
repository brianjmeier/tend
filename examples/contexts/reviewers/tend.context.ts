import { homedir } from "node:os"
import { join } from "node:path"
import { defineContext } from "tend"
import { defaultPiPersonalSubscriptionExtensions } from "../../profiles/pi-personal-subscription/profile"
import { createReviewersContextDefinition } from "./reviewer-context"
import { createReviewWorkspaceProvisioner } from "./review-workspaces"

export default defineContext(
  createReviewersContextDefinition({
    extensions: defaultPiPersonalSubscriptionExtensions(),
    provisionWorkspace: createReviewWorkspaceProvisioner(),
    sessionRoot: join(
      homedir(),
      "Library",
      "Application Support",
      "dev.michiadas.tend",
      "sessions",
      "reviewers",
    ),
  }),
)
