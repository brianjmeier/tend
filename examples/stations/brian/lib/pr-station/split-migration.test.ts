import { afterEach, describe, expect, test } from "bun:test"

import { decodeState } from "../lanes/memory"
import { STATE } from "./memory"
import { leaseBookHandedToFixers, partitionPrs, SPLIT_MARKER, splitFromPrs, SplitConflict, type SplitFiles } from "./split-migration"
import { tendOf, type Tend } from "./testing/tend"
import { DEV, ME } from "./testing/world"

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

const OLD = "/state/prs/prs.json"
const paths = (side: "fixers" | "reviewers") => ({ from: OLD, to: `/state/${side}/prs.json`, leaseBook: "/state/leases/book.json", me: DEV })
const BOOK = JSON.stringify({ version: 1, leases: [{ pr: 1, branch: "brian/the-1", holder: { kind: "station", id: "prs" } }, { pr: 2, branch: "brian/the-2", holder: { kind: "session", id: "sess-9" } }] })

const filesOver = (disk: Map<string, string>, failAfter: number | null = null): SplitFiles & { writes: string[] } => {
  const writes: string[] = []
  return {
    writes,
    read: async (path) => disk.get(path) ?? null,
    write: async (path, text) => {
      if (failAfter !== null && writes.length === failAfter) throw new Error("the disk went away")
      writes.push(path)
      disk.set(path, text)
    },
  }
}

/** A real old station's directory: one PR of mine being fixed and one of someone else's under review, written by the unsplit store, with a report in flight from each. */
const oldStation = async (): Promise<Map<string, string>> => {
  const written = new Map<string, string>()
  const tend = await tendOf({ switches: { fixing: "on", reviewing: "on" }, prs: [{ number: 1, author: ME, ci: "failing", failingChecks: ["unit"], remembered: { selfReviewedAtHead: true } }, { number: 7, ci: "green", requestedReviewers: [ME] }] }, { filesFrom: written })
  stands.push(tend)
  await tend.tick()
  const disk = new Map<string, string>()
  for (const [path, text] of written) if (path.startsWith("/state/prs.json")) disk.set(path.replace("/state/prs.json", OLD), text)
  disk.set("/state/prs/prs.reports.json", JSON.stringify([{ id: "r1", session: "sess-1", report: { kind: "nothing" } }, { id: "r2", session: "sess-2", report: { kind: "nothing" } }, { id: "r3", session: "sess-gone", report: { kind: "nothing" } }]))
  disk.set("/state/leases/book.json", BOOK)
  return disk
}
const stateOf = (disk: Map<string, string>, side: string) => JSON.parse(disk.get(`/state/${side}/prs.json`)!) as { switches: Record<string, string>; memories: Record<string, unknown>; engine: { assignments: { route: string }[] } }

describe("each station copies its part of the old Pull Requests state, once", () => {
  test("Brian's PRs and the fix routes go to Fixers, others' PRs and review routes to Reviewers, each with its own switch and its own sessions' reports", async () => {
    const disk = await oldStation()
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    await splitFromPrs("reviewers", filesOver(disk), paths("reviewers"))
    const fixers = stateOf(disk, "fixers")
    const reviewers = stateOf(disk, "reviewers")
    expect(Object.keys(fixers.memories)).toEqual(["1"])
    expect(Object.keys(reviewers.memories)).toEqual(["7"])
    expect(fixers.switches).toEqual({ fixing: "on" })
    expect(reviewers.switches).toEqual({ reviewing: "on" })
    expect(fixers.engine.assignments.map((entry) => entry.route)).toEqual(["pr:1:self-review", "pr:1:fix"])
    expect(reviewers.engine.assignments.map((entry) => entry.route)).toEqual(["pr:7:review"])
    expect(JSON.parse(disk.get("/state/fixers/prs.reports.json")!).map((entry: { id: string }) => entry.id)).toEqual(["r1", "r3"])
    expect(JSON.parse(disk.get("/state/reviewers/prs.reports.json")!).map((entry: { id: string }) => entry.id)).toEqual(["r2"])
    expect(disk.get("/state/fixers/prs.json.last-read.json")).toBe(disk.get("/state/prs/prs.json.last-read.json"))
    expect(disk.has("/state/reviewers/prs.json.last-read.json")).toBe(false)
  })

  test("each split state reads through the store's own decoder, keeping only its side's PR, sessions and switch", async () => {
    const disk = await oldStation()
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    await splitFromPrs("reviewers", filesOver(disk), paths("reviewers"))
    for (const [side, mine, session, switchName] of [["fixers", 1, "sess-1", "fixing"], ["reviewers", 7, "sess-2", "reviewing"]] as const) {
      const decoded = decodeState(disk.get(`/state/${side}/prs.json`)!, { ...STATE, path: `/state/${side}/prs.json`, switches: [switchName] })
      expect([...decoded.memories.keys()]).toEqual([mine])
      expect(Object.values(decoded.memories.get(mine)!.sessions).map((each) => each?.id)).toEqual([session])
      expect(decoded.switches as Record<string, string>).toEqual({ [switchName]: "on" })
    }
  })

  test("a PR the last read does not name goes by its lanes: a review lane to Reviewers, anything else to Fixers", () => {
    const state = JSON.stringify({ version: 1, switches: {}, memories: { "3": { sessions: { review: { id: "s3" } } }, "4": { sessions: { fix: { id: "s4" } } }, "5": { sessions: {} } }, engine: { assignments: [{ route: "pr:3:cleanup" }, { route: "pr:4:cleanup" }], receipts: [], generations: { "pr:3:review": 1, "pr:4:fix": 2 } } })
    const fixers = JSON.parse(partitionPrs("fixers", { "prs.json": state }, ME)["prs.json"]!)
    const reviewers = JSON.parse(partitionPrs("reviewers", { "prs.json": state }, ME)["prs.json"]!)
    expect(Object.keys(fixers.memories)).toEqual(["4", "5"])
    expect(Object.keys(reviewers.memories)).toEqual(["3"])
    expect(reviewers.engine.assignments).toEqual([{ route: "pr:3:cleanup" }])
    expect(fixers.engine.generations).toEqual({ "pr:4:fix": 2 })
  })

  test("a held-reply run comment goes where the held-reply lane runs, Reviewers, as its routes and sessions do", () => {
    const state = JSON.stringify({ version: 1, switches: {}, memories: {}, engine: { assignments: [], receipts: [], generations: {} } })
    const runs = JSON.stringify([{ run: { pr: 3, lane: "held-reply" } }, { run: { pr: 4, lane: "fix" } }, { run: { pr: 5, lane: "review" } }])
    const sources = { "prs.json": state, "prs.json.run-comments.json": runs }
    expect(JSON.parse(partitionPrs("reviewers", sources, ME)["prs.json.run-comments.json"]!)).toEqual([{ run: { pr: 3, lane: "held-reply" } }, { run: { pr: 5, lane: "review" } }])
    expect(JSON.parse(partitionPrs("fixers", sources, ME)["prs.json.run-comments.json"]!)).toEqual([{ run: { pr: 4, lane: "fix" } }])
  })

  test("the last read's author decides before any lane: someone else's PR with no review session yet is Reviewers'", () => {
    const state = JSON.stringify({ version: 1, switches: {}, memories: { "6": { sessions: {} }, "8": { sessions: { review: { id: "s8" } } } }, engine: { assignments: [], receipts: [], generations: {} } })
    const lastRead = JSON.stringify({ version: 2, facts: [{ number: 6, author: "alice" }, { number: 8, author: DEV }] })
    const reviewers = JSON.parse(partitionPrs("reviewers", { "prs.json": state, "prs.json.last-read.json": lastRead }, DEV)["prs.json"]!)
    expect(Object.keys(reviewers.memories)).toEqual(["6"])
  })

  test("Fixers hands the old station's leases to itself once; others' holds are left alone, and Reviewers never touches the book", async () => {
    const disk = await oldStation()
    await splitFromPrs("reviewers", filesOver(disk), paths("reviewers"))
    expect(disk.get("/state/leases/book.json")).toBe(BOOK)
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    expect(JSON.parse(disk.get("/state/leases/book.json")!).leases.map((lease: { holder: unknown }) => lease.holder)).toEqual([{ kind: "station", id: "fixers" }, { kind: "session", id: "sess-9" }])
    expect(leaseBookHandedToFixers(disk.get("/state/leases/book.json")!)).toBeNull()
  })

  test("a crash after any file, then a rerun, ends with the same bytes as one clean run", async () => {
    const clean = await oldStation()
    const once = filesOver(clean)
    await splitFromPrs("fixers", once, paths("fixers"))
    for (let crashAt = 0; crashAt < once.writes.length; crashAt += 1) {
      const disk = await oldStation()
      await expect(splitFromPrs("fixers", filesOver(disk, crashAt), paths("fixers"))).rejects.toThrow("the disk went away")
      await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
      for (const [path, text] of clean) expect(disk.get(path)).toBe(text)
    }
  })

  test("a target that already holds other state refuses by name and writes nothing; the marker skips a second run; the old state is never changed", async () => {
    const disk = await oldStation()
    const before = new Map([...disk].filter(([path]) => path.startsWith("/state/prs/")))
    disk.set("/state/fixers/prs.json", "{\"version\":1,\"memories\":{}}")
    const refused = filesOver(disk)
    await expect(splitFromPrs("fixers", refused, paths("fixers"))).rejects.toThrow(new SplitConflict("/state/fixers/prs.json already holds other state, and fixers has not split from prs yet: move it aside or delete it, then restart the station."))
    expect(refused.writes).toEqual([])
    disk.delete("/state/fixers/prs.json")
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    expect(disk.has("/state/fixers/prs.json")).toBe(true)
    const again = filesOver(disk)
    await splitFromPrs("fixers", again, paths("fixers"))
    expect(again.writes).toEqual([])
    for (const [path, text] of before) expect(disk.get(path)).toBe(text)
  })

  test("with no old state there is nothing to split, and the marker is written", async () => {
    const disk = new Map<string, string>()
    await splitFromPrs("reviewers", filesOver(disk), paths("reviewers"))
    expect([...disk.keys()]).toEqual([`/state/reviewers/${SPLIT_MARKER}`])
    expect(disk.has(`/state/reviewers/${SPLIT_MARKER}`)).toBe(true)
  })
})
