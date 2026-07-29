import { join } from "node:path"
import { defineContext } from "tend"
import { createCodexSmokeContextDefinition } from "./codex-smoke"

// NOT INSTALLED BY DEFAULT. This file only activates if you copy the
// codex-smoke directory into a home's contexts directory (on the devbox test
// home, `~/.tend/contexts/codex-smoke/`). It runs locally on that home's
// daemon and only touches the test clone below.
//
// codex resolves to `~/.tend/bin/codex` (falling back to PATH codex) — that is
// install layout owned by provisioning, not context state. The test clone
// lives in this context's own state directory; override repoPath to point
// somewhere else.
export default defineContext((tend) =>
  createCodexSmokeContextDefinition({
    repoPath: join(tend.stateDirectory("codex-smoke"), "repo"),
  }),
)
