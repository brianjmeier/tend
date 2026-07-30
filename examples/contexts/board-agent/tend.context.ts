import { defineContext } from "tend"
import { boardAgentCommand } from "./board-agent"

/**
 * A context whose sessions each get a board keeper of their own.
 *
 * Everything that makes this the Board Agent pattern is in `board-agent.ts`:
 * the base prompt, the skills, and the single `board(intent)` tool. This file
 * is only the wiring, and it is deliberately this short — the pattern is a
 * companion plus a command, not a subsystem.
 *
 * Copy this directory into `~/.tend/contexts/`, rename the context, and start
 * editing the prompt. Nothing here is privileged: a session in this context is
 * an ordinary session, and the companion beside it is an ordinary companion.
 */
export default defineContext({
  id: "board-agent",
  title: "Board Agent",
  setup: (toolkit) =>
    toolkit.setPresentation({
      status: { text: "Ready", tone: "positive" },
      components: [
        {
          type: "canvas",
          properties: {
            elements: [
              {
                kind: "text",
                x: 12,
                y: 28,
                text: "each session here keeps its own board — it says what changed, a companion draws it",
                size: 14,
                color: "#1a1a1a",
                author: "agent",
              },
            ],
            width: 620,
            height: 100,
          },
        },
      ],
    }),
  /**
   * The companion is declared on first use rather than at session creation,
   * because declaring it is idempotent and free — `boardAgentFor` reaches the
   * same conversation every time. A session that never calls `board` never
   * spawns one, and there is no lifecycle handler here to keep in step.
   */
  commands: [boardAgentCommand()],
})
