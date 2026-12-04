import { describe, expect, test } from "bun:test"

import { actsFor, defineRole, getTendy, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import { RegionId, startedBy } from "../../../../packages/protocol/src/index"
import reviewerRole from "../../../../roles/reviewer/index"
import github from "../../../../toolkits/github/index"
import { head, ok, signedIn } from "../../../../toolkits/github/fixtures"
import memory from "../../../../toolkits/memory/index"
import pr from "../../../../toolkits/pr/index"
import review from "../../../../toolkits/review/index"
import type { Script } from "../../../../packages/world/src/fake"
import { COMMENTS, FILES, idOf, KIM, LINK, leadOn, lookerOn, opened, read, refusal, REVIEWS, reviewsSent, shownAt } from "./fixtures"
import reviewers, { AUTO_REVIEW, CLOSED_ENDS, GUARDIANS, TAKE_MS, UNTAKEN_MINUTES, WATCH } from "./index"
import { askedWords, POSTED_ENDS, endedFirstWords, guardsWords, hereWords, lostWords, noWorktreeWords, untakenWords, wouldGuardWords } from "./words"

const REPOSITORY = "https://github.com/o/r"

const builder = defineRole({ id: "builder", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-2", offeredFirst: false })

const bytes = (said: string): Uint8Array => new TextEncoder().encode(said)

const ends = (stdout: string): Script => ({ kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: bytes(stdout), stderr: new Uint8Array() } })

// A board's list is read again on asking once five seconds have passed since its last read: a minute would run the next look, with nothing queued for it.
const AGAIN_GAP_MS = 5_000

const REASON = "1 file it changes: src/kettle.ts"

type Guarding = "off" | "show" | "hand"

// Settings in the fake garden are one for every garden, so the watcher's garden holds the repository and the guardian's holds none: the guardian's own look finds nothing to watch, as with Watch off in its garden.
const plantedWith = async (guarding: Guarding) => {
  const g: Garden = garden({ toolkits: [reviewers, github, pr, review, memory], roles: [leadOn("reviewers.desk"), reviewerRole, builder] })
  signedIn(g.world.processes, "t0ken")
  g.clone(REPOSITORY)
  g.choose(AUTO_REVIEW, true)
  g.choose(WATCH, true)
  g.choose(GUARDIANS, guarding)
  const keeper = g.wear("lead")
  expect((await keeper.chooseRepository("own", REPOSITORY)).kind).toBe("done")
  const watcher = startedBy(await keeper.start({ role: "lead", parent: actsFor(keeper.caller), name: "Watch", brief: "Watch the pull requests.", machine: null, route: null, once: null }))!
  for (const toolkit of ["reviewers", "pr", "github"]) expect(g.carry(watcher, "lead", toolkit).kind).toBe("done")
  const fern = idOf(g.wear("builder"))
  g.roster.put({ ...getTendy(g.roster.roster(), fern)!, name: "Fern", worktree: "/w/fern" })
  for (const toolkit of ["reviewers", "pr"]) expect(g.carry(fern, "builder", toolkit).kind).toBe("done")
  expect(g.startFrom(fern, "reviewer", "reviewers.review").kind).toBe("done")
  g.world.processes.scriptArgs("git", ["-C", "/w/fern", "rev-parse"], ends("fern/kettle\n"))
  g.world.processes.scriptArgs("git", ["-C", "/w/fern", "remote"], ends(`${REPOSITORY}.git\n`))
  g.world.processes.scriptArgs("git", ["-C", "/w/fern", "diff"], ends("src/kettle.ts\nsrc/other.ts\n"))
  const looker = lookerOn(g)
  const files = () => g.world.http.respond("GET", FILES, ok([{ filename: "src/kettle.ts", status: "modified", additions: 1, deletions: 1, changes: 2, patch: "@@ -1 +1 @@\n-cold\n+hot\n" }]))
  const parentOf = (tendy: string): string | null => getTendy(g.roster.roster(), tendy as TendyId)?.parent ?? null
  const row = async (): Promise<{ readonly word: string | null; readonly opens: string | null; readonly group: string | null }> => {
    await g.advance(AGAIN_GAP_MS)
    expect((await g.again(watcher, "reviewers.pulls", {})).kind).toBe("read")
    const shown = g.reading(watcher, "reviewers.pulls", {})
    const items = shown !== null && shown.kind === "read" ? (shown.value as unknown as { readonly items: readonly { readonly word: string | null; readonly opens: string | null; readonly group: string | null }[] }).items : []
    const [first] = items
    return first === undefined ? { word: null, opens: null, group: null } : { word: first.word, opens: first.opens, group: first.group }
  }
  // The guardian stands in Home's garden and the watcher in the keeper's, so Home's Automations stop the guardian's take alone.
  const takes = (on: boolean): void => g.automate(g.home, on ? "on" : "off")
  return { g, watcher, fern, files, parentOf, row, takes, ...looker }
}

const handedOver = async () => {
  const planting = await plantedWith("hand")
  planting.files()
  await planting.look([opened(7, 1, KIM)])
  await planting.g.advance(TAKE_MS)
  await planting.g.acted()
  const [first] = planting.starts()
  if (first === undefined) throw new Error("no Reviewer started")
  return { ...planting, reviewer: first.tendy, as: planting.g.tendOf(first.tendy) }
}

describe("the watcher looks only where Watch is on", () => {
  test("with Watch off the listener asks nothing of GitHub and starts nothing", async () => {
    const { g, look, starts } = await plantedWith("off")
    g.choose(WATCH, false)
    await look([opened(7, 1, KIM)])
    expect([g.world.http.sent().length, starts()]).toEqual([0, []] as never)
  })
})

describe("with guardians shown, the pick is on the row and the review is read here", () => {
  test("the Tendy that changes the pull request's files would guard it, and its Reviewer starts in the watcher's garden", async () => {
    const { files, look, starts, parentOf, watcher, row } = await plantedWith("show")
    files()
    await look([opened(7, 1, KIM)])
    expect([starts().map((one) => parentOf(one.tendy)), (await row()).word]).toEqual([[watcher], wouldGuardWords("Fern", REASON)])
  })

  test("with guardians off, nothing is read of who works on what, and the row says nothing of guardians", async () => {
    const { g, files, look, starts, parentOf, watcher, row } = await plantedWith("off")
    files()
    await look([opened(7, 1, KIM)])
    expect([starts().map((one) => parentOf(one.tendy)), (await row()).word, g.record().ranOn, g.world.processes.ran().filter((one) => one.args.includes("/w/fern")).length]).toEqual([[watcher], null, [], 0] as never)
  })
})

describe("with guardians handed, the guardian's garden takes the review", () => {
  test("the watcher keeps an ask and starts nothing; the guardian's take starts one Reviewer inside its own garden, once", async () => {
    const planting = await plantedWith("hand")
    planting.files()
    const { g, look, starts, parentOf, fern, row, takes } = planting
    await g.advance(4 * TAKE_MS)
    takes(false)
    await look([opened(7, 1, KIM)])
    const asked = [starts().length, await row()]
    takes(true)
    await look([opened(7, 1, KIM)])
    expect([asked, starts().map((one) => [parentOf(one.tendy), one.once]), (await row()).word]).toEqual([
      [0, { word: askedWords("Fern", REASON), opens: fern, group: "Being read" }],
      [[fern, `reviewer of ${LINK} at ${head(7, 1)} after 0 reviews there`]],
      guardsWords("Fern", REASON),
    ] as never)
  })

  test("the guardian's Reviewer reads the work, posts its review on GitHub, and keeps a memory of it in its own hand", async () => {
    const { g, as, reviewer } = await handedOver()
    const work = await read(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    const posted = await as.call("review.post", { verdict: "ask for changes", words: "abc1234\nsrc/kettle.ts:1 boils dry." })
    const recalled = await as.call("memory.recall", { about: "", touching: [] })
    const kept = recalled.kind === "done" ? (recalled.done["inFull"] as readonly { readonly about: string; readonly words: string; readonly paths: readonly string[]; readonly by: string }[]) : []
    expect([work.kind, refusal(posted), reviewsSent(g)]).toEqual(["done", "done", [["REQUEST_CHANGES", head(7, 1), "abc1234\nsrc/kettle.ts:1 boils dry."]]] as never)
    expect(kept.map((one) => [one.about, one.words, one.paths, one.by])).toEqual([[`Reviewed ${LINK}: ask for changes`, "abc1234\nsrc/kettle.ts:1 boils dry.", ["src/kettle.ts"], getTendy(g.roster.roster(), reviewer as TendyId)!.name]])
  })

  test("an approval its Reviewer holds is kept for the person, whose press on that Reviewer's board posts it; the guardian's take then ends the Reviewer", async () => {
    const { g, as, reviewer, look } = await handedOver()
    await read(g, as, 1)
    await as.call("reviewers.hold", { reasons: ["critical code"], weakSpots: [] })
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    g.world.http.respond("POST", COMMENTS, ok({ id: 90, html_url: `${LINK}#issuecomment-90` }))
    const kept = await as.call("review.post", { verdict: "approve", words: "Ran the kettle tests." })
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    await g.advance(AGAIN_GAP_MS)
    expect((await g.again(reviewer as TendyId, "reviewers.held", {})).kind).toBe("read")
    const pressed = await g.pressOn(reviewer as TendyId, { region: RegionId.spelled("held"), at: 0, label: "Approve it", tool: "reviewers.approve", input: { pullRequest: LINK, head: head(7, 1) } })
    await look([opened(7, 1, KIM)])
    expect([refusal(kept), refusal(pressed), reviewsSent(g).map(([event]) => event), g.record().ends.filter((one) => one.tendy === reviewer).map((one) => one.why)]).toEqual(["done", "done", ["APPROVE"], [POSTED_ENDS]] as never)
  })

  test("once the pull request closes, the watcher forgets it and the guardian's take ends its Reviewer", async () => {
    const { g, look, reviewer } = await handedOver()
    const outcome = await look([{ ...opened(7, 1, KIM), state: "CLOSED" }])
    await g.advance(TAKE_MS)
    await g.acted()
    expect([outcome.filter((one) => JSON.stringify(one).includes("failed")).length, g.record().ends.filter((one) => one.tendy === reviewer).map((one) => one.why)]).toEqual([0, [CLOSED_ENDS]] as never)
  })
})

describe("when the guardian's garden does not take it, the watcher reads it here, saying why on the row", () => {
  test("with no Tendy working on the repository, it is read here", async () => {
    const { g, fern, files, look, starts, parentOf, watcher, row } = await plantedWith("hand")
    g.roster.put({ ...getTendy(g.roster.roster(), fern as TendyId)!, worktree: null })
    files()
    await look([opened(7, 1, KIM)])
    expect([starts().map((one) => parentOf(one.tendy)), (await row()).word]).toEqual([[watcher], hereWords(noWorktreeWords("o/r"))])
  })

  const untaken = async () => {
    const planting = await plantedWith("hand")
    planting.files()
    await planting.g.advance(4 * TAKE_MS)
    planting.takes(false)
    await planting.look([opened(7, 1, KIM)])
    return planting
  }

  test(`an ask not taken within ${UNTAKEN_MINUTES} minutes is withdrawn, and its Reviewer starts here`, async () => {
    const { look, starts, watcher, row } = await untaken()
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    const waiting = [starts().length, (await row()).word]
    await look([opened(7, 1, KIM)])
    expect([waiting, starts().map((one) => one.by), (await row()).word]).toEqual([[0, askedWords("Fern", REASON)], [{ kind: "tendy", tendy: watcher }], hereWords(untakenWords("Fern", UNTAKEN_MINUTES))] as never)
  })

  test("a guardian that ended before it took the ask leaves it to the watcher at the next look", async () => {
    const { g, fern, look, starts, parentOf, watcher, row } = await untaken()
    await g.leave(fern as TendyId, { kind: "tendy", tendy: g.home })
    await look([opened(7, 1, KIM)])
    expect([starts().map((one) => parentOf(one.tendy)), (await row()).word]).toEqual([[watcher], hereWords(endedFirstWords("Fern"))])
  })

  test("a guardian's Reviewer that ended with no review posted is followed by one here", async () => {
    const { g, fern, look, starts, parentOf, watcher, reviewer, row } = await handedOver()
    await g.leave(reviewer as TendyId, { kind: "tendy", tendy: fern as TendyId })
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    expect([starts().map((one) => one.by), (await row()).word]).toEqual([[{ kind: "tendy", tendy: fern }, { kind: "tendy", tendy: watcher }], hereWords(lostWords("Fern"))] as never)
  })
})
