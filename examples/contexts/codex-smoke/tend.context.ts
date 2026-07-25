import { defineContext } from "tend"
import { createCodexSmokeContextDefinition } from "./codex-smoke"

// NOT INSTALLED BY DEFAULT. This file only activates if you copy the
// codex-smoke directory into a home's contexts directory (on the devbox test
// home, `~/.tend/contexts/codex-smoke/`). It runs locally on that home's
// daemon and only touches the test clone below.
//
// Defaults target the devbox test kit: codex at `~/.tend/bin/codex` (falling
// back to PATH codex) and the clone at `~/.tend/test/michiadas`. Override
// repoPath to point somewhere else.
export default defineContext(createCodexSmokeContextDefinition())
