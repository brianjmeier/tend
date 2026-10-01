import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { actionPointsOf, decodeActionPointsProposed, decodePrepared, decodePrepareRefinement, decodeProposeActionPoints, NO_REFINEMENT, publishRefinement, readRefinement, refinementPath, type Refinement } from "./refinement-items"

const garbage: string[] = []
afterEach(() => { for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true }) })
const temp = () => {
  const path = mkdtempSync(join(tmpdir(), "refinement-items-"))
  garbage.push(path)
  return path
}

const MEETING = { title: "Sprint Grooming", start: Date.parse("2026-10-02T13:00:00Z"), end: Date.parse("2026-10-02T14:00:00Z") }

const REFINEMENT: Refinement = {
  publishedAt: Date.parse("2026-10-01T10:00:00Z"),
  meeting: MEETING,
  presenter: { sessionId: "s-presenter", isAlive: true },
  isFollowedUp: false,
  projects: [{
    name: "Deadlines",
    agent: { sessionId: "s-deadlines", isAlive: true },
    summary: { specced: 1, speccing: 0, none: 1, open: 1, proposed: 1, split: 0 },
    tickets: [
      { key: "THE-1", title: "Emit Deadline events", spec: "specced", blockedBy: [], questions: [], assignee: "", proposals: [] },
      { key: "THE-2", title: "Deadline\n  digest", spec: "none", blockedBy: ["THE-1"], questions: ["Weekly or daily?"], assignee: "Alan", proposals: ["split", "assign"] },
    ],
  }],
}

test("what Backlog publishes of a prep reads back as written, titles one line; nothing written, or a file that is not one, is no prep", async () => {
  const root = temp()
  const path = join(root, "refinement.json")
  expect(await readRefinement(path)).toEqual(NO_REFINEMENT)
  await publishRefinement(path, REFINEMENT)
  const read = await readRefinement(path)
  expect(read.projects[0]!.tickets[1]!.title).toBe("Deadline digest")
  expect(read.projects[0]!.tickets[1]!.questions).toEqual(["Weekly or daily?"])
  expect(read.presenter).toEqual({ sessionId: "s-presenter", isAlive: true })
  writeFileSync(path, JSON.stringify({ ...REFINEMENT, projects: "many" }))
  expect(await readRefinement(path)).toEqual(NO_REFINEMENT)
})

test("the published file lives under the publisher's state root", () => {
  expect(refinementPath({ XDG_STATE_HOME: "/state" }, "backlog")).toBe("/state/tend/backlog/refinement.json")
})

test("prepare-refinement carries a meeting and at least one project; tickets only when named", () => {
  expect(decodePrepareRefinement({ meeting: MEETING, projects: ["Deadlines"] })).toEqual({ meeting: MEETING, projects: ["Deadlines"] })
  expect(decodePrepareRefinement({ meeting: MEETING, projects: ["Deadlines"], tickets: ["THE-1"] })).toEqual({ meeting: MEETING, projects: ["Deadlines"], tickets: ["THE-1"] })
  expect(decodePrepareRefinement({ meeting: MEETING, projects: [] })).toBeNull()
  expect(decodePrepareRefinement({ meeting: { ...MEETING, end: MEETING.start - 1 }, projects: ["Deadlines"] })).toBeNull()
  expect(decodePrepareRefinement({ projects: ["Deadlines"] })).toBeNull()
  expect(decodePrepared({ projects: ["Deadlines"] })).toEqual({ projects: ["Deadlines"] })
  expect(decodePrepared({})).toBeNull()
})

test("action points travel as clipped lines with their reasons; none, or too many, are refused saying so", () => {
  const sent = actionPointsOf(MEETING, [{ title: " Ask Alan \n about cycles ", reason: "He took it in grooming" }, { title: "", reason: "empty" }])
  expect(sent.points).toEqual([{ title: "Ask Alan about cycles", reason: "He took it in grooming" }])
  expect(decodeProposeActionPoints(sent)).toEqual(sent)
  expect(() => actionPointsOf(MEETING, [])).toThrow("at least one action point")
  expect(() => actionPointsOf(MEETING, Array.from({ length: 21 }, (_, index) => ({ title: `Point ${index}`, reason: "r" })))).toThrow("at most 20")
  expect(decodeProposeActionPoints({ meeting: MEETING, points: [] })).toBeNull()
  expect(decodeActionPointsProposed({ proposed: 2 })).toEqual({ proposed: 2 })
  expect(decodeActionPointsProposed({ proposed: -1 })).toBeNull()
})
