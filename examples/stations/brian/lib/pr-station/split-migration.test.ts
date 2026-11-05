import { afterEach, describe, expect, test } from "bun:test"

import { decodeState } from "../lanes/memory"
import { STATE } from "./memory"
import { foldRetiredReports, LEAD_HANDOVER, leaseBookHandedToFixers, monitorsRebound, partitionPrs, retargetedFromPrs, REVIEWERS_ASSIGNMENT_OFFSET, SPLIT_MARKER, splitFromPrs, SplitConflict, splitLine, takeOverRetiredLead, withSetterRebound, type SplitFiles } from "./split-migration"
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
  test("Brian's PRs and the fix routes go to Fixers, others' PRs and review routes to Reviewers, each with its own switch", async () => {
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

const LEAD = "sess-old-lead"
const TALK_BACK = JSON.stringify({ version: 1, entries: [{ slot: "prs-lead", role: "frontline", sessionId: LEAD, heard: { input: 3, mail: 2 } }] })
const LAST_READ = JSON.stringify({ version: 2, facts: [{ number: 1, author: DEV }, { number: 2, author: DEV }, { number: 7, author: "alice" }] })
const OLD_TEXT = JSON.stringify({ version: 1, switches: {}, memories: { "1": { sessions: { fix: { id: "sess-1" } } }, "7": { sessions: { review: { id: "sess-2" } } } }, engine: { version: 1, nextAssignment: 40, assignments: [], receipts: [], generations: {} } })
const monitor = (id: string, sessionId: string, prs: number[] | null) => (prs === null ? { id, sessionId, name: id, kind: "timer", timer: { dueAt: "2026-11-06T00:00:00.000Z" } } : { id, sessionId, name: id, kind: "pr", pr: { prs, require: ["ci-green-at-head"] }, then: { kind: "mail" } })
const MONITORS = JSON.stringify({ version: 1, monitors: [monitor("gate-mine", LEAD, [1, 2]), monitor("theirs", LEAD, [7]), monitor("mixed", LEAD, [1, 7]), monitor("timer", LEAD, null), monitor("worker-own", "sess-2", [7])] })
const WATCHES = JSON.stringify({ version: 1, watches: [{ id: "w-mine", lead: LEAD, subjects: ["1"], when: [], at: "x" }, { id: "w-theirs", lead: LEAD, subjects: ["7"], when: [], at: "x" }] })
const entry = (slot: string, extra: Record<string, unknown>) => ({ slot, role: "background", origin: { kind: "station", stationId: "prs", goal: "g" }, supervisor: null, root: slot, goal: "g", ...extra })
const ROSTER = JSON.stringify({ version: 1, entries: [
  entry("fixer", { sessionId: "sess-1", workspace: { mode: "isolated", cwd: "/state/prs-workers/workspaces/fixer/checkout" } }),
  entry("reviewer", { sessionId: "sess-2", workspace: { mode: "isolated", cwd: "/state/prs-workers/workspaces/reviewer/checkout" } }),
  entry("failed-review", { goal: "Review PR #7 (alice/x → main) at head 1." }),
  entry("failed-fix", { goal: "Fix PR #2 (brian/y → main)." }),
  entry("archived", { sessionId: "sess-2", archived: true }),
] })
const leadState = (): Map<string, string> => new Map([
  ["/state/prs/prs.json", OLD_TEXT], ["/state/prs/prs.json.last-read.json", LAST_READ], ["/state/prs/lead-talk-back.json", TALK_BACK],
  ["/state/prs/monitors.json", MONITORS], ["/state/prs/lead-watches.json", WATCHES], ["/state/prs/roster.json", ROSTER],
])
const listIn = (disk: Map<string, string>, path: string, key: string) => (JSON.parse(disk.get(path)!) as Record<string, { id?: string; slot?: string }[]>)[key]!

describe("the old lead's monitors, watches and rules carry over to the lead whose station holds their PRs", () => {
  test("each monitor and watch goes by its PRs' owner (mixed or none: Fixers), a worker's own by its session; each side that got any expects its lead to take them", async () => {
    const disk = leadState()
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    await splitFromPrs("reviewers", filesOver(disk), paths("reviewers"))
    expect(listIn(disk, "/state/fixers/monitors.json", "monitors").map((record) => record.id)).toEqual(["gate-mine", "mixed", "timer"])
    expect(listIn(disk, "/state/reviewers/monitors.json", "monitors").map((record) => record.id)).toEqual(["theirs", "worker-own"])
    expect(listIn(disk, "/state/fixers/lead-watches.json", "watches").map((watch) => watch.id)).toEqual(["w-mine"])
    expect(listIn(disk, "/state/reviewers/lead-watches.json", "watches").map((watch) => watch.id)).toEqual(["w-theirs"])
    expect(JSON.parse(disk.get(`/state/fixers/${LEAD_HANDOVER}`)!)).toEqual({ version: 1, from: LEAD })
    expect(JSON.parse(disk.get(`/state/reviewers/${LEAD_HANDOVER}`)!)).toEqual({ version: 1, from: LEAD })
    expect(disk.has("/state/fixers/lead-talk-back.json")).toBe(false)
  })

  test("the new lead takes them once it stands: its monitors, watches and the rules the old lead set name it, and a second pass changes nothing", async () => {
    const disk = leadState()
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    let monitors = listIn(disk, "/state/fixers/monitors.json", "monitors") as { id: string; sessionId: string }[]
    let book = { version: 1, leases: [{ pr: 1, holder: null, gates: [{ name: "attack", setBy: LEAD }], rules: { rules: [{ kind: "after", pr: 2, setBy: LEAD }, { kind: "preview", setBy: "brian" }] } }] }
    const opened: string[] = []
    const seams = {
      files: filesOver(disk), dir: "/state/fixers",
      lead: async () => { opened.push("new-lead"); return "new-lead" },
      rebindMonitors: async (from: string, to: string) => { monitors = monitorsRebound(monitors, from, to) },
      rebindSetters: async (from: string, to: string) => { book = withSetterRebound(book, from, to) },
    }
    expect(await takeOverRetiredLead(seams)).toBe("new-lead")
    expect(monitors.map((record) => record.sessionId)).toEqual(["new-lead", "new-lead", "new-lead"])
    expect(listIn(disk, "/state/fixers/lead-watches.json", "watches").map((watch) => (watch as { lead: string }).lead)).toEqual(["new-lead"])
    expect(book.leases[0]!.rules.rules.map((rule) => rule.setBy)).toEqual(["new-lead", "brian"])
    expect(book.leases[0]!.gates.map((gate) => gate.setBy)).toEqual(["new-lead"])
    expect(await takeOverRetiredLead(seams)).toBeNull()
    expect(opened).toEqual(["new-lead"])
  })

  test("with no old lead and nothing of its to carry, no side expects a takeover", async () => {
    const disk = new Map([["/state/prs/prs.json", OLD_TEXT]])
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    expect(disk.has(`/state/fixers/${LEAD_HANDOVER}`)).toBe(false)
  })
})

describe("the old roster's live entries move to the side each session lands on", () => {
  test("a session's entry goes where its PR went; one that never launched goes by the PR its goal names; archived ones stay behind; the old station's name becomes the side's", async () => {
    const disk = leadState()
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    await splitFromPrs("reviewers", filesOver(disk), paths("reviewers"))
    const fixers = listIn(disk, "/state/fixers/roster.json", "entries") as { slot: string; origin: { stationId: string }; workspace?: { cwd: string } }[]
    const reviewers = listIn(disk, "/state/reviewers/roster.json", "entries") as { slot: string; origin: { stationId: string } }[]
    expect(fixers.map((each) => each.slot)).toEqual(["fixer", "failed-fix"])
    expect(reviewers.map((each) => each.slot)).toEqual(["reviewer", "failed-review"])
    expect(fixers.map((each) => each.origin.stationId)).toEqual(["fixers", "fixers"])
    expect(reviewers.map((each) => each.origin.stationId)).toEqual(["reviewers", "reviewers"])
    expect(fixers[0]!.workspace!.cwd).toBe("/state/prs-workers/workspaces/fixer/checkout")
  })

  test("a roster or monitor list the station wrote before its copy is merged, its own items kept; prs.json that stands still refuses", async () => {
    const disk = leadState()
    disk.set("/state/fixers/roster.json", JSON.stringify({ version: 1, entries: [entry("fixer", { sessionId: "sess-1", goal: "already here" }), entry("babysitter", { sessionId: "sess-9" })] }))
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    const merged = listIn(disk, "/state/fixers/roster.json", "entries") as { slot: string; goal: string }[]
    expect(merged.map((each) => [each.slot, each.goal])).toEqual([["fixer", "already here"], ["babysitter", "g"], ["failed-fix", "Fix PR #2 (brian/y → main)."]])
    const standing = leadState()
    standing.set("/state/reviewers/prs.json", "{}")
    await expect(splitFromPrs("reviewers", filesOver(standing), paths("reviewers"))).rejects.toBeInstanceOf(SplitConflict)
  })
})

describe("reports the retired station queued reach the side that holds their session, once", () => {
  const queued = (entries: unknown[]) => JSON.stringify(entries)
  test("each side files its own sessions' reports; an unknown session's reviewed report is Reviewers', any other Fixers'; a second pass files nothing; the old mailbox is never written", async () => {
    const disk = leadState()
    const mailbox = queued([{ id: "r1", session: "sess-1", report: { kind: "nothing" } }, { id: "r2", session: "sess-2", report: { kind: "nothing" } }, { id: "r3", session: "sess-gone", report: { kind: "reviewed" } }, { id: "r4", session: "sess-gone", report: { kind: "fixed" } }])
    disk.set("/state/prs/prs.reports.json", mailbox)
    const filed: Record<string, string[]> = { fixers: [], reviewers: [] }
    for (const side of ["fixers", "reviewers"] as const) {
      const files = filesOver(disk)
      expect(await foldRetiredReports(side, files, paths(side), async (session, report) => { filed[side]!.push(`${session}:${(report as { kind: string }).kind}`) })).toBeGreaterThan(0)
      expect(files.writes.every((path) => path.startsWith(`/state/${side}/`))).toBe(true)
    }
    expect(filed).toEqual({ fixers: ["sess-1:nothing", "sess-gone:fixed"], reviewers: ["sess-2:nothing", "sess-gone:reviewed"] })
    disk.set("/state/prs/prs.reports.json", queued([...JSON.parse(mailbox), { id: "r5", session: "sess-1", report: { kind: "pushed" } }]))
    const again: string[] = []
    await foldRetiredReports("fixers", filesOver(disk), paths("fixers"), async (session) => { again.push(session) })
    expect(again).toEqual(["sess-1"])
    expect(await foldRetiredReports("fixers", filesOver(disk), paths("fixers"), async () => { throw new Error("filed twice") })).toBe(0)
    expect(disk.get("/state/prs/prs.reports.json")).toBe(queued([...JSON.parse(mailbox), { id: "r5", session: "sess-1", report: { kind: "pushed" } }]))
  })
})

describe("boots after the copy", () => {
  test("Fixers takes the old station's name off the lease book on every boot, after the marker too: holds, and the rules and gates it set", async () => {
    const disk = await oldStation()
    await splitFromPrs("fixers", filesOver(disk), paths("fixers"))
    const rolledBack = { version: 1, leases: [{ pr: 3, holder: { kind: "station", id: "prs" }, gates: [{ name: "merge rules", setBy: "prs" }], rules: { rules: [{ kind: "preview", setBy: "prs" }, { kind: "note", text: "x", setBy: "brian" }] } }] }
    disk.set("/state/leases/book.json", JSON.stringify(rolledBack))
    expect(await splitFromPrs("fixers", filesOver(disk), paths("fixers"))).toEqual({ kind: "already" })
    const book = JSON.parse(disk.get("/state/leases/book.json")!)
    expect(book.leases[0].holder).toEqual({ kind: "station", id: "fixers" })
    expect(book.leases[0].gates[0].setBy).toBe("fixers")
    expect(book.leases[0].rules.rules.map((rule: { setBy: string }) => rule.setBy)).toEqual(["fixers", "brian"])
  })

  test("Reviewers' assignment ids start past Fixers' so the two never mint the same id", () => {
    const fixers = JSON.parse(partitionPrs("fixers", { "prs.json": OLD_TEXT }, DEV)["prs.json"]!)
    const reviewers = JSON.parse(partitionPrs("reviewers", { "prs.json": OLD_TEXT }, DEV)["prs.json"]!)
    expect(fixers.engine.nextAssignment).toBe(40)
    expect(reviewers.engine.nextAssignment).toBe(40 + REVIEWERS_ASSIGNMENT_OFFSET)
  })

  test("the copy says what it wrote, and a boot after it says it wrote nothing", async () => {
    const disk = new Map([["/state/prs/prs.json", OLD_TEXT]])
    const first = await splitFromPrs("reviewers", filesOver(disk), paths("reviewers"))
    expect(splitLine("reviewers", first)).toBe("reviewers split from prs: wrote /state/reviewers/prs.json.")
    expect(splitLine("reviewers", await splitFromPrs("reviewers", filesOver(disk), paths("reviewers")))).toBe("reviewers split from prs already; wrote nothing.")
  })
})

test("everything about one PR goes to its owner's side, so a memory never names an assignment the other side holds: the old review lane on Brian's own PR stays with it in Fixers", () => {
  const state = JSON.stringify({ version: 1, switches: {}, memories: { "5": { sessions: {}, uncertainEffects: { "manual:5:review:3:1": { assignmentId: "3" } } }, "6": { sessions: {} } }, engine: { version: 1, nextAssignment: 5, assignments: [{ id: "3", route: "pr:5:review" }, { id: "4", route: "pr:6:fix" }], receipts: [{ route: "pr:5:review", assignmentId: "3" }], generations: { "pr:5:review": 1 } } })
  const lastRead = JSON.stringify({ version: 2, facts: [{ number: 5, author: DEV }, { number: 6, author: DEV }] })
  const fixers = JSON.parse(partitionPrs("fixers", { "prs.json": state, "prs.json.last-read.json": lastRead }, DEV)["prs.json"]!)
  const reviewers = JSON.parse(partitionPrs("reviewers", { "prs.json": state, "prs.json.last-read.json": lastRead }, DEV)["prs.json"]!)
  expect(Object.keys(fixers.memories)).toEqual(["5", "6"])
  expect(fixers.engine.assignments.map((each: { id: string }) => each.id)).toEqual(["3", "4"])
  expect(fixers.engine.receipts).toEqual([{ route: "pr:5:review", assignmentId: "3" }])
  expect(reviewers.engine.assignments).toEqual([])
})

test("a PR no memory or last read names goes by the lanes its routes ran: a review lane's to Reviewers", () => {
  const state = JSON.stringify({ version: 1, switches: {}, memories: {}, engine: { version: 1, nextAssignment: 3, assignments: [{ id: "1", route: "pr:8:review" }, { id: "2", route: "pr:8:cleanup" }], receipts: [], generations: {} } })
  expect(JSON.parse(partitionPrs("reviewers", { "prs.json": state }, DEV)["prs.json"]!).engine.assignments.map((each: { id: string }) => each.id)).toEqual(["1", "2"])
})

test("a Worker's ref to a desk of the old station points at Fixers; other refs, and refs already moved, are left alone", () => {
  const pr = { kind: "pr", id: "#3", target: { station: "prs", desk: "3" } }
  const ticket = { kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }
  expect(retargetedFromPrs([pr, ticket])).toEqual([{ ...pr, target: { station: "fixers", desk: "3" } }, ticket])
  expect(retargetedFromPrs([ticket, { ...pr, target: { station: "fixers", desk: "3" } }])).toBeNull()
})
