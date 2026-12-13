import { describe, expect, test } from "bun:test"

import { actsFor, defineRole, type Json, type Role, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import { startedBy } from "../../../../packages/protocol/src/index"
import fixerRole from "../../../../roles/fixer/index"
import build from "../../../../toolkits/build/index"
import gardenToolkit from "../../../../toolkits/garden/index"
import github from "../../../../toolkits/github/index"
import { answer, detailOf, ok, pull, signedIn, TEND } from "../../../../toolkits/github/fixtures"
import messages from "../../../../toolkits/messages/index"
import pr from "../../../../toolkits/pr/index"
import push from "../../../../toolkits/push/index"
import tendyToolkit from "../../../../toolkits/tendy/index"
import followUps, { LOOK_MS, MOST, QUIET_MS, START_AT } from "./index"

const role = (id: string, tools: readonly string[], board: string) => defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board, helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const FIXER = role("fixer", ["pr.take", "pr.tended", "pr.owes"], "board.garden")

const ONE = { owner: "o", repo: "r", number: 1 }

const LINK = "https://github.com/o/r/pull/1"

const MINUTE = 60_000

const HOUR = 60 * MINUTE

const ana = { __typename: "User", login: "ana" }

const threadOf = (n: number) => ({ id: `T${n}`, isResolved: false, comments: { totalCount: 1, nodes: [{ author: ana, body: `nit ${n}`, pullRequestReview: { state: "COMMENTED" } }] }, latest: { nodes: [{ author: ana }] } })

const approvedWith = (threads: number) => detailOf({ ...pull(1, 1), reviewThreads: { nodes: Array.from({ length: threads }, (_, at) => threadOf(at + 1)) } }, { login: TEND })

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

const plantedWith = async (fixer: Role, fixers: number, reads: number) => {
  const g: Garden = garden({ toolkits: [followUps, pr, github, push, gardenToolkit, tendyToolkit, messages, build], roles: [role("lead", [], "follow-ups.queue"), fixer, role("builder", ["build.handIn", "build.stop"], "board.garden")] })
  signedIn(g.world.processes, "t0ken")
  const lead = g.wear("lead")
  expect(g.carry(idOf(lead), "fixer", "follow-ups").kind).toBe("done")
  const started = await Promise.all(Array.from({ length: fixers }, async () => startedBy(await lead.start({ role: "fixer", parent: actsFor(lead.caller), name: null, brief: "Fix what the shelf's pull request owes.", machine: null, route: null, repository: null, once: null, reads: { kind: "tip" }, tells: "nobody" }))!))
  for (const [at, fixing] of started.entries()) expect((await g.tendOf(fixing).call("pr.take", { ...ONE, number: at + 1 })).kind).toBe("done")
  const look = async (threads: number) => {
    for (const _ of Array.from({ length: reads })) answer(g.world.http, approvedWith(threads))
    const looked = await g.advance(LOOK_MS)
    await g.acted()
    return looked
  }
  const quiet = async (ms: number): Promise<void> => {
    await g.advance(ms)
    await g.acted()
  }
  const open = async (): Promise<Json> => {
    await g.advance(MINUTE)
    const read = g.reading(idOf(lead), "follow-ups.open", {})
    return read?.kind === "read" && typeof read.value === "object" && read.value !== null && "items" in read.value ? (read.value.items as Json) : (read as Json)
  }
  const starts = () => g.record().starts.filter((one) => one.role === "builder")
  const builds = () => starts().map((one) => ({ parent: g.roster.roster().entries.find((entry) => entry.id === one.tendy)?.parent ?? null, lines: one.brief.split("\n").filter((line) => line.startsWith("- ")) }))
  return { g, lead, started, look, quiet, open, starts, builds }
}

const planted = () => plantedWith(FIXER, 1, 2)

const lineIn = (link: string, n: number): string => `- ${link}: @ana's thread is unresolved (thread:T${n})`

const lineOf = (n: number): string => lineIn(LINK, n)

const linesOf = (from: number, to: number): readonly string[] => Array.from({ length: to - from + 1 }, (_, at) => lineOf(from + at))

const itemOf = (n: number) => ({ id: `${LINK} thread:T${n}`, title: `@ana's thread is unresolved (thread:T${n})`, end: LINK, word: null, tone: "plain", group: "follow-ups", tags: [], progress: null })

const itemsOf = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => itemOf(from + at))

describe("follow-ups, carried by the Fixers of a garden", () => {
  test("three follow-ups of an approved pull request are filed, once each however many looks report them, shown on the garden's board, and no Builder starts", async () => {
    const { look, open, builds } = await planted()
    await look(3)
    await look(3)
    expect([await open(), builds()]).toEqual([itemsOf(1, 3), []] as never)
  })

  test(`the ${START_AT}th open follow-up starts one Builder beside the Fixer on all of them, and the next one waits for another`, async () => {
    const { lead, look, open, builds } = await planted()
    await look(START_AT - 1)
    const before = builds().length
    await look(START_AT)
    const once = builds()
    await look(START_AT + 1)
    expect([before, once, builds().length, await open()]).toEqual([0, [{ parent: idOf(lead), lines: linesOf(1, START_AT) }], 1, [itemOf(START_AT + 1)]] as never)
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
    expect([first, left, builds().map((one) => one.lines), await open()]).toEqual([[linesOf(1, MOST)], [itemOf(MOST + 1)], [linesOf(1, MOST), [lineOf(MOST + 1)]], []] as never)
  })

  for (const ending of ["the person ends it with no result", "it stops with build.stop and its garden ends it"] as const)
    test(`a Builder that ends having fixed nothing gives its follow-ups back: when ${ending}, the ten are open again ahead of the eleventh, and the next look starts one Builder on all eleven`, async () => {
      const { g, lead, look, open, starts, builds } = await planted()
      await look(START_AT)
      await look(START_AT + 1)
      const first = starts()[0]!.tendy
      if (ending === "the person ends it with no result") await g.leave(first, { kind: "person" })
      else {
        expect((await g.tendOf(first).call("build.stop", { why: "The shelf's tests do not run here." })).kind).toBe("done")
        expect((await lead.end(first, "stuck")).kind).toBe("done")
      }
      const back = await open()
      await look(START_AT + 1)
      expect([back, builds().map((one) => one.lines), await open()]).toEqual([itemsOf(1, START_AT + 1), [linesOf(1, START_AT), linesOf(1, START_AT + 1)], []] as never)
    })

  test("a Builder that hands in and ends drops its batch: nothing comes back and no other Builder starts", async () => {
    const { g, lead, look, open, starts } = await planted()
    await look(START_AT)
    const first = starts()[0]!.tendy
    g.worktree(first, "https://github.com/o/r.git")
    const head = g.commitIn(first)
    answer(g.world.http, ok({ data: { repository: { defaultBranchRef: { name: "main" }, branch: { target: { oid: head } }, pullRequests: { nodes: [{ number: 1, url: LINK, isCrossRepository: false }] } } } }))
    expect((await g.tendOf(first).call("build.handIn", { branch: first, head, summary: "The ten follow-ups are fixed." })).kind).toBe("done")
    expect((await lead.end(first, "done")).kind).toBe("done")
    await look(START_AT)
    expect([await open(), starts().length]).toEqual([[], 1] as never)
  })

  test("two Fixers of one garden, each holding a pull request that owes five, looking at the same moment start one Builder on all ten", async () => {
    const { started, look, builds } = await plantedWith(FIXER, 2, 4)
    const looked = await look(START_AT / 2)
    const acting = looked.filter((one) => one.listener === "file" && one.seen === "acting").map((one) => (one.for.kind === "tendy" ? one.for.tendy : null))
    const both = [...linesOf(1, START_AT / 2), ...Array.from({ length: START_AT / 2 }, (_, at) => lineIn("https://github.com/o/r/pull/2", at + 1))]
    expect([acting.sort(), builds().map((one) => [...one.lines].sort())]).toEqual([[...started].sort(), [[...both].sort()]] as never)
  })

  test("carried by the stock Fixer, its listener runs as it and files what that Fixer's pull request owes", async () => {
    const { look, open } = await plantedWith(fixerRole, 1, 12)
    await look(3)
    expect(await open()).toEqual(itemsOf(1, 3) as never)
  })
})
