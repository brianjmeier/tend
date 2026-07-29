import { join } from "node:path"
import { defineContext } from "tend"
import { createPrBabysittersContextDefinition } from "./pr-babysitters"

export default defineContext((tend) =>
  createPrBabysittersContextDefinition({
    repository: "brianjmeier/michiadas",
    // Reading the WORKERS context's manifest is this context's actual job —
    // it babysits PRs that worker sessions produced, so it must map PR →
    // worker session → clone. The relative layout inside state/workers is a
    // contract between the two contexts, kept here where it is visible.
    manifestPath: join(
      tend.stateDirectory("workers"),
      "workspaces",
      "manifest.json",
    ),
    cursorPath: join(tend.stateDirectory("pr-babysitters"), "comments.json"),
  }),
)
