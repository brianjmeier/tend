import { describe, expect, test } from "bun:test"
import { agentCaller } from "tend/testing"
import { local, type ActionProps, type SessionRef, type StationProps, type Tend } from "tend"
import { zellij } from "tend/terminals"

import { COMMITS_ONLY_REF } from "../commits-only"
import type { Report } from "./memory"
import { createRetiringPrsStation, RENAMED, retargetedFromPrs, retirePass } from "./retiring"

const OLD_STATE = JSON.stringify({ version: 5, memories: { "1": { sessions: { fix: { id: "fixer-1" } } }, "7": { sessions: { review: { id: "reviewer-7" } } } } })
type Seen = { session: string; refs?: SessionRef[]; alive?: boolean; running?: boolean }
const sessionOf = ({ session, refs = [], alive = true, running = false }: Seen): StationProps["sessions"][number] =>
  ({ id: session, callsign: session, identityRevision: 0, machine: "local", displayName: session, refs, alive, asks: [], conversation: { status: running ? "running" : "idle" } } as unknown as StationProps["sessions"][number])

const world = (seen: readonly Seen[]) => {
  const moved: [string, string][] = []
  const archived: string[] = []
  const filed: { side: string; session: string; report: Report }[] = []
  const refs = new Map(seen.map((each) => [each.session, each.refs ?? []]))
  const tend = { sessions: {
    move: async (id: string, station: string) => { moved.push([id, station]) },
    archive: async (id: string) => { archived.push(id) },
    identity: async (id: string) => ({ identityRevision: 0, displayName: id, subtitle: null, refs: [...(refs.get(id) ?? [])] }),
    rename: async (id: string, identity: { refs: SessionRef[] }) => { refs.set(id, identity.refs) },
  } } as unknown as Tend
  const ctx = { sessions: seen.map(sessionOf) } as StationProps
  const seams = { readOldState: async () => OLD_STATE, stationOf: (side: "fixers" | "reviewers") => side, fileReport: async (side: "fixers" | "reviewers", session: string, report: Report) => { filed.push({ side, session, report }) } }
  return { tend, ctx, seams, moved, archived, filed, refs }
}

describe("the retiring Pull Requests station hands its sessions on", () => {
  test("a resting session moves to the side its PR went to; a running one waits", async () => {
    const { tend, ctx, seams, moved } = world([{ session: "fixer-1" }, { session: "reviewer-7" }, { session: "busy", running: true }, { session: "stranger" }])
    await retirePass(tend, ctx, seams)
    expect(moved).toEqual([["fixer-1", "fixers"], ["reviewer-7", "reviewers"], ["stranger", "fixers"]])
  })

  test("a first-line fixer moves wearing commits-only; a reviewer does not", async () => {
    const { tend, ctx, seams, refs } = world([{ session: "fixer-1", refs: [{ kind: "pr", id: "#1" }] }, { session: "reviewer-7" }])
    await retirePass(tend, ctx, seams)
    expect(refs.get("fixer-1")).toEqual([{ kind: "pr", id: "#1" }, { kind: COMMITS_ONLY_REF, id: "1" }])
    expect(refs.get("reviewer-7")).toEqual([])
  })

  test("the old lead and its lock keepers are archived, never moved", async () => {
    const { tend, ctx, seams, moved, archived } = world([{ session: "lead", refs: [{ kind: "prs-lead", id: "lead" }] }, { session: "keeper", refs: [{ kind: "prs-lock-keeper", id: "x" }] }])
    await retirePass(tend, ctx, seams)
    expect(archived).toEqual(["lead", "keeper"])
    expect(moved).toEqual([])
  })

  test("a report from a turn that began before the split reaches the mailbox of the station that holds its PR; progress answers with the new names", async () => {
    const { tend, seams, filed } = world([])
    const station = createRetiringPrsStation(local({ terminal: zellij() }), seams)
    const props = (session: string) => ({ caller: agentCaller(session), sessions: [], agentChoice: { kind: "not-requested" }, checked: null } as unknown as ActionProps)
    await station.actions!.report!.run(tend, { pr: 7, kind: "nothing", reason: "already reviewed" } as never, props("reviewer-7"))
    expect(filed).toEqual([{ side: "reviewers", session: "reviewer-7", report: { kind: "nothing", reason: "already reviewed" } }])
    await expect(Promise.resolve(station.actions!.progress!.run(tend, {} as never, props("fixer-1")))).rejects.toThrow(RENAMED)
  })
})

test("a Worker's ref to a desk of the old station points at Fixers; other refs, and refs already moved, are left alone", () => {
  const pr = { kind: "pr", id: "#3", target: { station: "prs", desk: "3" } }
  const ticket = { kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }
  expect(retargetedFromPrs([pr, ticket])).toEqual([{ ...pr, target: { station: "fixers", desk: "3" } }, ticket])
  expect(retargetedFromPrs([ticket, { ...pr, target: { station: "fixers", desk: "3" } }])).toBeNull()
})
