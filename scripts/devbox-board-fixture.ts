/*
 * Prints the board document the devbox stub session posts to
 * `POST /v1/agent/artifacts` as artifact `"board"` — the rail the pi
 * `board_update` tool writes on.
 *
 * The components are NOT a hand-written imitation of a board. They come from
 * pr-medics' own `buildFleetBoard`, compiled by `src/board.ts`, so what lands on
 * the container is the real producer's output travelling the real wire. An
 * imitation would prove that some JSON reaches the daemon; this proves that the
 * fleet board does.
 *
 * The stub is bash on a box with no bun, so the document is compiled here, on
 * the Mac, and shipped beside the program.
 *
 * argv: <session-id>  — the id the live session-ref points at.
 */

import {
  buildFleetBoard,
  classifyPullRequest,
  type FleetBoardEntry,
} from "../examples/contexts/pr-medics/pr-medics"
import { compileBoardDocument } from "../src/board"

const sessionId = process.argv[2]
if (sessionId === undefined || sessionId.length === 0) {
  console.error("usage: bun scripts/devbox-board-fixture.ts <session-id>")
  process.exit(64)
}

// A small fleet with one medic out on it — enough that the board carries every
// shape the renderer has to resolve live: a group, a session-ref pointing at a
// real session on this home, a printed receipt, a plan, and an ask.
const entries: readonly FleetBoardEntry[] = [
  {
    pullRequest: classifyPullRequest({
      number: 2862,
      title: "the ADR gate keeps failing",
      isDraft: false,
      baseRefName: "main",
      mergeable: "CONFLICTING",
      reviewDecision: null,
      latestReviews: [],
      statusCheckRollup: [
        { name: "ADR Approval Gate", conclusion: "FAILURE" },
        { name: "unit", conclusion: "FAILURE" },
      ],
    }),
    medicSessionId: sessionId,
  },
  {
    pullRequest: classifyPullRequest({
      number: 2871,
      title: "typecheck is red on the examples project",
      isDraft: false,
      baseRefName: "main",
      mergeable: "MERGEABLE",
      reviewDecision: null,
      latestReviews: [],
      statusCheckRollup: [{ name: "typecheck", conclusion: "FAILURE" }],
    }),
  },
  {
    pullRequest: classifyPullRequest({
      number: 2884,
      title: "stacked on 2871",
      isDraft: true,
      baseRefName: "feature/2871",
      mergeable: "MERGEABLE",
      reviewDecision: null,
      latestReviews: [],
      statusCheckRollup: [{ name: "unit", conclusion: "SUCCESS" }],
    }),
  },
]

console.log(
  JSON.stringify(compileBoardDocument(buildFleetBoard(entries, true))),
)
