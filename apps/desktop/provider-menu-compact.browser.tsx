import { browserRendererIO, createRendererRoot } from "../../packages/renderer/src/platform/renderer-io"

import "../../packages/kit/src/design-system.css"
import { ProgramMenu } from "../../packages/kit/src/program-menu"
import type { ConversationProgram } from "../../packages/tend/src/handle"

const rows: ConversationProgram[] = [
  { id: "pi", label: "Pi", state: "installed", available: true, reason: "Dev shell · executable unverified" },
  { id: "claude-code", label: "Claude Code", state: "installed", available: true, reason: "Dev shell · executable unverified" },
  { id: "codex", label: "Codex", state: "installed", available: true, reason: "Dev shell · executable unverified" },
  { id: "opencode", label: "OpenCode", state: "installed", available: true, reason: "Dev shell · executable unverified" },
]

createRendererRoot(document.getElementById("root")!, browserRendererIO()).render(
  <div className="min-h-screen bg-paper p-6">
    <div className="relative w-[280px]">
      <ProgramMenu rows={rows} currentId="pi" placement="below" onChoose={() => {}}>
        <p className="m-0 px-2 py-1.5 text-meta text-muted">Switching wakes this conversation on the program you choose.</p>
      </ProgramMenu>
    </div>
  </div>,
)
