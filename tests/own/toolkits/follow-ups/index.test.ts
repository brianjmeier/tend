import { describe, expect, test } from "bun:test"

import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden } from "tend/testing"

import { startedBy } from "../../../../packages/protocol/src/index"
import github from "../../../../toolkits/github/index"
import { answer, detailOf, pull, TEND } from "../../../../toolkits/github/fixtures"
import pr from "../../../../toolkits/pr/index"
import followUps, { LOOK_MS, MOST, QUIET_MS, START_AT } from "./index"

const role = (id: string, tools: readonly string[]) => defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" } })

const ONE = { owner: "o", repo: "r", number: 1 }

const LINK = "https://github.com/o/r/pull/1"

const HOUR = 60 * 60_000

const ana = { __typename: "User", login: "ana" }

const threadOf = (n: number) => ({ id: `T${n}`, isResolved: false, comments: { nodes: [{ author: ana, body: `nit ${n}`, pullRequestReview: { state: "COMMENTED" } }] }, latest: { nodes: [{ author: ana }] } })

const approvedWith = (threads: number) => detailOf({ ...pull(1, 1), reviewThreads: { nodes: Array.from({ length: threads }, (_, at) => threadOf(at + 1)) } }, { login: TEND })

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

const planted = async () => {
  const g = garden({ toolkits: [followUps, pr, github], roles: [role("lead", []), role("fixer", ["pr.take", "pr.held", "pr.owes"]), role("builder", [])] })
  g.choose("github.token", "t0ken")
  const lead = g.wear("lead")
  expect(g.carry(idOf(lead), "fixer", "follow-ups").kind).toBe("done")
  const started = startedBy(await lead.start("fixer", "Fix what the shelf's pull request owes.", "inside"))
  if (started === null) throw new Error("the lead started no fixer")
  const fixer = g.tendOf(started)
  expect((await fixer.call("pr.take", ONE)).kind).toBe("done")
  const look = async (threads: number): Promise<void> => {
    answer(g.world.http, approvedWith(threads))
    answer(g.world.http, approvedWith(threads))
    await g.advance(LOOK_MS)
    await g.acted()
  }
  const quiet = async (ms: number): Promise<void> => {
    await g.advance(ms)
    await g.acted()
  }
  const open = async (): Promise<Json> => {
    const read = await fixer.call("follow-ups.open", {})
    return read.kind === "done" ? (read.done["open"] ?? null) : read.kind
  }
  const builds = () => g.record().starts.filter((one) => one.role === "builder").map((one) => ({ parent: g.roster.roster().entries.find((entry) => entry.id === one.tendy)?.parent ?? null, lines: one.brief.split("\n").filter((line) => line.startsWith("- ")) }))
  return { lead, look, quiet, open, builds }
}

const lineOf = (n: number): string => `- ${LINK}: @ana's thread is unresolved (thread:T${n})`

const linesOf = (from: number, to: number): readonly string[] => Array.from({ length: to - from + 1 }, (_, at) => lineOf(from + at))

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

describe("follow-ups, carried by the Fixers of a garden", () => {
  test("three follow-ups of an approved pull request are filed, once each however many looks report them, and no Builder starts", async () => {
    const { look, open, builds } = await planted()
    await look(3)
    await look(3)
    expect([await open(), builds()]).toEqual([[1, 2, 3].map((n) => ({ pull: LINK, why: `@ana's thread is unresolved (thread:T${n})` })), []] as never)
  })

  test(`the ${START_AT}th open follow-up starts one Builder beside the Fixer on all of them, and the next one waits for another`, async () => {
    const { lead, look, open, builds } = await planted()
    await look(START_AT - 1)
    const before = builds().length
    await look(START_AT)
    const once = builds()
    await look(START_AT + 1)
    expect([before, once, builds().length, await open()]).toEqual([0, [{ parent: idOf(lead), lines: linesOf(1, START_AT) }], 1, [{ pull: LINK, why: `@ana's thread is unresolved (thread:T${START_AT + 1})` }]] as never)
  })

  test("two follow-ups and then none new: no Builder at 23 hours, and one on both at 24", async () => {
    const { look, quiet, builds } = await planted()
    await look(2)
    await quiet(23 * HOUR)
    const at23 = builds().length
    await quiet(HOUR)
    expect([at23, builds().map((one) => one.lines), QUIET_MS]).toEqual([0, [linesOf(1, 2)], 24 * HOUR] as never)
  })

  test(`a Builder is started on ${MOST} at most: ${MOST + 1} at once start one on the first ${MOST}, and the last waits for the next, which a quiet day starts`, async () => {
    const { look, quiet, open, builds } = await planted()
    await look(MOST + 1)
    const first = builds().map((one) => one.lines)
    const left = await open()
    await quiet(QUIET_MS)
    expect([first, left, builds().map((one) => one.lines), await open()]).toEqual([[linesOf(1, MOST)], [{ pull: LINK, why: `@ana's thread is unresolved (thread:T${MOST + 1})` }], [linesOf(1, MOST), [lineOf(MOST + 1)]], []] as never)
  })

  test("a Tendy that does not carry follow-ups is refused its list", async () => {
    const { lead } = await planted()
    expect(whyOf(await lead.call("follow-ups.open", {}))).toBe("lead does not pick follow-ups.open")
  })
})
