import { expect, test } from "bun:test"

import { DAY_BOARD_OPERATIONS, dayBoardScopesOf, isDayBoardSession } from "./day-board-scopes"

test("Day board reach uses only the assistant ref or missing refs, never a display name", () => {
  const assistant = { id: "assistant", refs: [{ kind: "day-assistant" }] }
  const fork = { id: "fork-of-fork", displayName: "Day assistant (fork)" }
  const ordinary = { id: "ordinary", refs: [] }
  const report = { id: "report", refs: [{ kind: "report-run" }] }
  const doubleFor = { id: "double", refs: [{ kind: "double-for", id: "worker" }] }
  const doubleReview = { id: "review", refs: [{ kind: "double-review", id: "worker" }] }
  const checkerNamedAssistant = { id: "checker", displayName: "Day assistant (fork)", refs: [{ kind: "checker" }] }

  for (const session of [assistant, fork, ordinary]) expect(isDayBoardSession(session)).toBe(true)
  for (const session of [report, doubleFor, doubleReview, checkerNamedAssistant]) expect(isDayBoardSession(session)).toBe(false)

  expect(dayBoardScopesOf(fork, "day")).toEqual([
    { operations: [...DAY_BOARD_OPERATIONS], resources: ["@tool", "fork-of-fork", "day"] },
    { operations: ["actions.day.boardPlace"], resources: ["@action"] },
  ])
  const boardOnly = dayBoardScopesOf(fork, "day").flatMap((grant) => grant.operations)
  expect(boardOnly).not.toContain("sessions.send")
  expect(boardOnly).not.toContain("actions.day.proposeBlock")
  expect(dayBoardScopesOf(report, "day")).toEqual([])
})
