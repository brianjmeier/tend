import { describe, expect, test } from "bun:test"

import { defineRole, defineToolkit, doneAll, type Answer, type Tend } from "../../../../packages/tend/src/index"
import { readingDaemon } from "./test-support/bench"

const MINUTE = 60_000

const SHED = "https://example.com/o/shed.git"

const allowing = defineToolkit({
  id: "notes",
  name: "Notes",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "all", when: async () => true, then: async () => ({ kind: "allow", reason: "fine", words: null }) }], helpers: [] },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})

describe("a Builder's listener", () => {
  test("standing in its worktree, runs a command there and reads its output", async () => {
    const seen: Answer[] = []
    const builder = defineRole({
      id: "builder",
      tools: [],
      listens: [{ id: "status", every: MINUTE, when: async () => true, then: async (tend: Tend) => {
        seen.push(await tend.run("git status --short"))
        return { kind: "settled" }
      } }],
      skills: [],
      settings: [],
      secrets: [],
      board: "board.garden",
      helpers: [],
      carries: [],
      worksIn: { kind: "worktree" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    })
    const b = await readingDaemon([allowing], [builder])
    const fern = await b.stand("builder", SHED)
    b.processes.scriptArgs("/bin/sh", ["-c", "git status --short"], { kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new TextEncoder().encode(" M notes.md\n"), stderr: new Uint8Array() } })
    await b.advance(MINUTE)
    await b.acted()
    const worktree = fern.roster().entries.find((entry) => fern.caller.who.kind === "tendy" && entry.id === fern.caller.who.tendy)?.worktree ?? null
    expect(worktree).not.toBeNull()
    expect([seen, b.processes.ran().filter((one) => one.program === "/bin/sh").map((one) => one.cwd)]).toEqual([
      [doneAll({ exit: { kind: "code", code: 0 }, stdout: " M notes.md\n", stderr: "", cut: null })],
      [worktree!],
    ])
  })
})
