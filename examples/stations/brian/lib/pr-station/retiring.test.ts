import { describe, expect, test } from "bun:test"
import { agentCaller } from "tend/testing"
import { local, type ActionProps, type SessionRef, type StationHealthListing, type StationProps, type Tend } from "tend"
import { zellij } from "tend/terminals"

import { COMMITS_ONLY_REF } from "../commits-only"
import type { Report } from "./memory"
import { createRetiringPrsStation, RENAMED, retargetedFromPrs, retirePass, type RetiringSeams } from "./retiring"

const OLD_STATE = JSON.stringify({ version: 5, memories: { "1": { sessions: { fix: { id: "fixer-1" } } }, "7": { sessions: { review: { id: "reviewer-7" } } }, "9": { sessions: { cleanup: { id: "cleaner-9" } } } } })
const LAST_READ = JSON.stringify({ version: 2, facts: [{ number: 1, author: "dev" }, { number: 7, author: "alice" }, { number: 9, author: "bob" }] })
type Seen = { session: string; refs?: SessionRef[]; alive?: boolean; running?: boolean }
const sessionOf = ({ session, refs = [], alive = true, running = false }: Seen): StationProps["sessions"][number] =>
  ({ id: session, callsign: session, identityRevision: 0, machine: "local", displayName: session, refs, alive, asks: [], conversation: { status: running ? "running" : "idle" } } as unknown as StationProps["sessions"][number])

const healthy = (ids: readonly string[], conditions: { kind: string; detail: string }[] = []): StationHealthListing =>
  ({ hosts: [{ machine: "local", local: true, stations: ids.map((stationId) => ({ stationId, title: stationId, destinationName: stationId, activation: { fingerprint: "f" }, conditions, stack: [] })) }], unreachable: [] })

const TARGETS: RetiringSeams["targets"] = {
  fixers: {
    report: { description: "report", input: {}, access: "station" },
    progress: { description: "progress", input: {}, access: "station" },
    mergeRules: { description: "rules", input: { pr: { type: "number" }, rules: { type: "array", items: "string" } }, access: "all" },
    view: { description: "view", input: { pr: { type: "number" } }, access: "all" },
    explain: { description: "explain", input: { pr: { type: "number" } }, access: "all" },
    push: { description: "push", input: { pr: { type: "number" } }, access: "user" },
  },
  reviewers: {
    report: { description: "report", input: {}, access: "station" },
    progress: { description: "progress", input: {}, access: "station" },
    explain: { description: "explain", input: { pr: { type: "number" } }, access: "all" },
    post: { description: "post", input: { pr: { type: "number" } }, access: "user" },
  },
}

const world = (seen: readonly Seen[], health: StationHealthListing | Error = healthy(["fixers", "reviewers"])) => {
  const moved: [string, string][] = []
  const archived: string[] = []
  const queued: { session: string; report: Report }[] = []
  const forgotten: string[][] = []
  const invoked: { as: string; operation: string; input: unknown }[] = []
  const drawn: unknown[] = []
  const refs = new Map(seen.map((each) => [each.session, each.refs ?? []]))
  const tend = {
    sessions: {
      move: async (id: string, station: string) => { moved.push([id, station]) },
      archive: async (id: string) => { archived.push(id) },
      identity: async (id: string) => ({ identityRevision: 0, displayName: id, subtitle: null, refs: [...(refs.get(id) ?? [])] }),
      rename: async (id: string, identity: { refs: SessionRef[] }) => { refs.set(id, identity.refs) },
    },
    stations: { health: async () => { if (health instanceof Error) throw health; return health } },
    actions: { invoke: async (call: { as: string; operation: string; input: unknown }) => { invoked.push(call); return { ok: call.operation } } },
    draw: async (region: unknown) => { drawn.push(region) },
  } as unknown as Tend
  const ctx = { sessions: seen.map(sessionOf) } as StationProps
  const seams: RetiringSeams = {
    readOld: async () => ({ state: OLD_STATE, lastRead: LAST_READ }),
    me: "dev",
    stationOf: (side) => side,
    queueReport: async (session, report) => { queued.push({ session, report }) },
    forgetKeepers: async (sessions) => { forgotten.push([...sessions]) },
    targets: TARGETS,
  }
  return { tend, ctx, seams, moved, archived, queued, forgotten, invoked, drawn, refs }
}
const props = (session: string) => ({ caller: agentCaller(session), sessions: [], agentChoice: { kind: "not-requested" }, checked: null } as unknown as ActionProps)

describe("the retiring Pull Requests station hands its sessions on", () => {
  test("a resting session moves to the side its PR's owner went to, cleanup included; a running one waits; one on no PR goes to Fixers", async () => {
    const { tend, ctx, seams, moved } = world([{ session: "fixer-1" }, { session: "reviewer-7" }, { session: "cleaner-9" }, { session: "busy", running: true }, { session: "stranger" }])
    await retirePass(tend, ctx, seams)
    expect(moved).toEqual([["fixer-1", "fixers"], ["reviewer-7", "reviewers"], ["cleaner-9", "reviewers"], ["stranger", "fixers"]])
  })

  test("a first-line fixer moves wearing commits-only; a reviewer does not", async () => {
    const { tend, ctx, seams, refs } = world([{ session: "fixer-1", refs: [{ kind: "pr", id: "#1" }] }, { session: "reviewer-7" }])
    await retirePass(tend, ctx, seams)
    expect(refs.get("fixer-1")).toEqual([{ kind: "pr", id: "#1" }, { kind: COMMITS_ONLY_REF, id: "1" }])
    expect(refs.get("reviewer-7")).toEqual([])
  })

  test("the old lead and its lock keepers are archived once they rest, never mid-turn and never moved; an archived keeper leaves the keepers book", async () => {
    const { tend, ctx, seams, moved, archived, forgotten } = world([
      { session: "lead", refs: [{ kind: "prs-lead", id: "lead" }], running: true },
      { session: "keeper", refs: [{ kind: "prs-lock-keeper", id: "x" }] },
      { session: "busy-keeper", refs: [{ kind: "prs-lock-keeper", id: "y" }], running: true },
    ])
    await retirePass(tend, ctx, seams)
    expect(archived).toEqual(["keeper"])
    expect(forgotten).toEqual([["keeper"]])
    expect(moved).toEqual([])
    const rested = world([{ session: "lead", refs: [{ kind: "prs-lead", id: "lead" }] }])
    await retirePass(rested.tend, rested.ctx, rested.seams)
    expect(rested.archived).toEqual(["lead"])
    expect(rested.forgotten).toEqual([])
  })

  test("until Fixers and Reviewers both run, it moves and archives nothing and says what it waits for", async () => {
    for (const [health, line] of [
      [healthy(["fixers"]), "Waiting for Reviewers to run before any session moves: it is not loaded."],
      [healthy(["fixers", "reviewers"], [{ kind: "reload-failing", detail: "This station's build failed." }]), "Waiting for Fixers to run before any session moves: This station's build failed."],
      [new Error("unknown verb stations.health"), "Waiting for Fixers and Reviewers to run before any session moves: this daemon cannot say whether they do (unknown verb stations.health)."],
    ] as const) {
      const { tend, ctx, seams, moved, archived, drawn } = world([{ session: "fixer-1" }, { session: "lead", refs: [{ kind: "prs-lead", id: "lead" }] }], health)
      await retirePass(tend, ctx, seams)
      expect(moved).toEqual([])
      expect(archived).toEqual([])
      expect(drawn).toEqual([{ waiting: line }])
    }
  })
})

describe("an old verb called from a turn that began before the split", () => {
  test("a report is queued in the old station's own mailbox with the lane its old memory names, never in a new station's", async () => {
    const { tend, seams, queued } = world([])
    const station = createRetiringPrsStation(local({ terminal: zellij() }), seams)
    expect(await station.actions!.report!.run(tend, { pr: 7, kind: "nothing", reason: "already reviewed" } as never, props("reviewer-7"))).toEqual({ queued: "reviewers" })
    expect(queued).toEqual([{ session: "reviewer-7", report: { kind: "nothing", reason: "already reviewed" } }])
  })

  test("every other verb is forwarded as the caller to the side that holds its PR; one only one side has goes there", async () => {
    const { tend, seams, invoked } = world([])
    const station = createRetiringPrsStation(local({ terminal: zellij() }), seams)
    expect(Object.keys(station.actions!).sort()).toEqual(["explain", "mergeRules", "post", "progress", "push", "report", "view"])
    await station.actions!.mergeRules!.run(tend, { pr: 1, rules: ["preview"] } as never, props("fixer-1"))
    await station.actions!.explain!.run(tend, { pr: 7 } as never, props("fixer-1"))
    await station.actions!.view!.run(tend, { pr: 7 } as never, props("reviewer-7"))
    expect(invoked).toEqual([
      { as: "fixer-1", operation: "actions.fixers.mergeRules", input: { pr: 1, rules: ["preview"] } },
      { as: "fixer-1", operation: "actions.reviewers.explain", input: { pr: 7 } },
      { as: "reviewer-7", operation: "actions.fixers.view", input: { pr: 7 } },
    ])
  })

  test("a verb on both sides about a PR it does not know goes by the caller's own PR, and refuses by name when it cannot tell", async () => {
    const { tend, seams, invoked } = world([])
    const station = createRetiringPrsStation(local({ terminal: zellij() }), seams)
    await station.actions!.explain!.run(tend, { pr: 404 } as never, props("reviewer-7"))
    expect(invoked).toEqual([{ as: "reviewer-7", operation: "actions.reviewers.explain", input: { pr: 404 } }])
    await expect(Promise.resolve(station.actions!.explain!.run(tend, { pr: 404 } as never, props("stranger")))).rejects.toThrow("actions.prs.explain is now actions.fixers.explain for Brian's pull requests and actions.reviewers.explain for everyone else's; this call's PR is not one the old station held, and this session worked on none, so it cannot tell which.")
  })

  test("a verb only the new station's own sessions or Brian call refuses with its new name and when it can be called", async () => {
    const { tend, seams, invoked } = world([])
    const station = createRetiringPrsStation(local({ terminal: zellij() }), seams)
    await expect(Promise.resolve(station.actions!.progress!.run(tend, { pr: 1 } as never, props("fixer-1")))).rejects.toThrow("actions.prs.progress is now actions.fixers.progress, which runs only for Fixers' own sessions or Brian: this session moves to Fixers when this turn ends; call it there. " + RENAMED)
    await expect(Promise.resolve(station.actions!.push!.run(tend, { pr: 1 } as never, props("fixer-1")))).rejects.toThrow("actions.prs.push is now actions.fixers.push")
    expect(invoked).toEqual([])
  })

  test("its sessions hold the old verbs, and the new ones a PR worker holds on its side", async () => {
    const { seams } = world([])
    const station = createRetiringPrsStation(local({ terminal: zellij() }), seams)
    const grants = await station.sessionCapabilities!.forSession(sessionOf({ session: "reviewer-7" }) as never, { sessions: [] } as unknown as StationProps)
    const operations = grants.flatMap((grant) => grant.operations)
    expect(operations).toContain("actions.prs.report")
    expect(operations).toContain("actions.prs.mergeRules")
    expect(operations).toContain("actions.fixers.view")
    expect(operations).toContain("actions.reviewers.explain")
    expect(operations).not.toContain("actions.fixers.mergeRules")
    expect(operations).not.toContain("actions.fixers.explain")
  })
})

test("a Worker's ref to a desk of the old station points at Fixers; other refs, and refs already moved, are left alone", () => {
  const pr = { kind: "pr", id: "#3", target: { station: "prs", desk: "3" } }
  const ticket = { kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }
  expect(retargetedFromPrs([pr, ticket])).toEqual([{ ...pr, target: { station: "fixers", desk: "3" } }, ticket])
  expect(retargetedFromPrs([ticket, { ...pr, target: { station: "fixers", desk: "3" } }])).toBeNull()
})
