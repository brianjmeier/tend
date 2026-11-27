import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./programmark.signature"

export const ProgramMark = part({
  name: "ProgramMark",
  description: "The mark of a program kind, such as claude-code, codex, pi or opencode, in the text's colour and named by its name. A kind with no mark of its own draws the plain program mark.",
  props: z.object({ kind: words, name: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("row", [ProgramMark("claude-code", "Claude Code"), ProgramMark("codex", "Codex"), ProgramMark("pi", "Pi"), ProgramMark("opencode", "OpenCode"), ProgramMark("aider", "Aider")])', narrow: false },
})
