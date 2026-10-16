import { expect, test } from "bun:test"
import type { SessionPeer, SessionPeerRef } from "tend"

import { projectLeadRefOf } from "./lib/projects"
import { isLivePeer, PROJECT_LEAD_SKILL, projectLeadGrants, projectLeadSkill, projectLeadSpawn, restLeadsWithNoLivePeer, type LeadGlance } from "./project-lead"

const DEADLINES = { id: "p1", name: "Deadlines" }

const peer = (id: string, over: Partial<SessionPeer> = {}): SessionPeer => ({
  id, callsign: `called-${id}`, displayName: id, subtitle: null, refs: [{ kind: "project", id: "p1" }], station: { id: "workers", name: "Workers" }, archived: false,
  glance: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0 },
  ...over,
})

const glance = (status: NonNullable<SessionPeer["glance"]>["status"]) => ({ program: "pi", status, revision: 1, epoch: 1, pendingRequests: 0 })

const lead = (id: string, project: string, status: NonNullable<SessionPeer["glance"]>["status"], alive = status !== "exited"): LeadGlance => ({ id, alive, refs: [projectLeadRefOf({ id: project }, "backlog")], conversation: glance(status) })

const life = (peersOf: Readonly<Record<string, readonly SessionPeer[]>>) => {
  const asked: SessionPeerRef[] = []
  const rested: string[] = []
  return {
    asked, rested,
    life: {
      peers: async (ref: SessionPeerRef) => { asked.push(ref); return peersOf[ref.id] ?? [] },
      rest: async (id: string) => { rested.push(id) },
    },
  }
}

const UNSAID = /finish|complet|next ticket|what comes next|\bpick|prioriti[sz]|keep moving|advance|get (it|the project) done/i

test("the lead's brief names its project and what it reads and tells, and carries the fence: no ticket is started, ranked or owed, and Brian decides what is worked on", () => {
  const brief = projectLeadSkill(DEADLINES, "backlog")
  expect(brief).toContain("Deadlines")
  expect(brief).toContain("`actions.backlog.projectDesk` with `{project: \"p1\"}`")
  expect(brief).toContain("`actions.backlog.projectThread`")
  expect(brief).toContain("`actions.backlog.ticketNote`")
  expect(brief).toContain("`sessions.send`")
  expect(brief).toContain("`delivery: \"steer\"`")
  expect(brief).toContain("Brian decides what is worked on")
  expect(brief).toContain("Each session's ticket is its own scope")
  expect(brief).toContain("never that it should be started")
  expect(brief).not.toMatch(UNSAID)
})

test("the lead holds the project's reads and ticket notes on Backlog and its own session's mail, and no press that starts, specs, delegates, files or changes work", () => {
  const grants = projectLeadGrants("lead-1", "backlog")
  expect(grants).toEqual([
    { operations: ["actions.backlog.ticketNote", "actions.backlog.projectDesk", "actions.backlog.projectThread"], resources: ["@action"] },
    { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: ["lead-1"] },
    { operations: ["sessions.await"], resources: ["@tool"] },
  ])
  const operations = grants.flatMap((grant) => grant.operations)
  expect(operations.filter((operation) => /start|spec|delegate|collaborate|create|split|update|comment|post|open|report|spawn|revive|prompt|requests\.|actions\.workers|actions\.prs/i.test(operation))).toEqual([])
})

test("a lead is spawned wearing only its lead ref, never the project's, with its brief as a skill and no words of Backlog's: the person's words are its first turn", () => {
  expect(projectLeadSpawn(DEADLINES, "backlog")).toEqual({
    displayName: "Lead · Deadlines",
    refs: [{ kind: "project-lead", id: "p1", target: { station: "backlog", desk: "project:p1" } }],
    conversation: { skills: { [PROJECT_LEAD_SKILL]: projectLeadSkill(DEADLINES, "backlog") } },
  })
})

test("a peer is live while it stands with a conversation that is not resting, failed or stopping; archived and terminal peers are not", () => {
  expect(isLivePeer(peer("w"))).toBe(true)
  expect(isLivePeer(peer("w", { glance: glance("idle") }))).toBe(true)
  expect(isLivePeer(peer("w", { glance: glance("waiting") }))).toBe(true)
  expect(isLivePeer(peer("w", { glance: glance("compacting") }))).toBe(true)
  expect(isLivePeer(peer("w", { glance: glance("exited") }))).toBe(false)
  expect(isLivePeer(peer("w", { glance: glance("failed") }))).toBe(false)
  expect(isLivePeer(peer("w", { glance: glance("stopping") }))).toBe(false)
  expect(isLivePeer(peer("w", { archived: true }))).toBe(false)
  expect(isLivePeer(peer("w", { glance: null }))).toBe(false)
})

test("an idle lead whose project has no live peer is rested; with a live peer it is left as it is", async () => {
  const f = life({ p1: [peer("w-rests", { glance: glance("exited") }), peer("w-old", { archived: true })], p2: [peer("w-runs")] })
  await restLeadsWithNoLivePeer(f.life, [lead("lead-p1", "p1", "idle"), lead("lead-p2", "p2", "idle")])
  expect(f.asked).toEqual([{ kind: "project", id: "p1" }, { kind: "project", id: "p2" }])
  expect(f.rested).toEqual(["lead-p1"])
})

test("a lead at work, asking Brian, compacting or already resting is never touched, and no other session is ever rested", async () => {
  const f = life({})
  await restLeadsWithNoLivePeer(f.life, [
    lead("lead-runs", "p1", "running"), lead("lead-asks", "p1", "waiting"), lead("lead-compacts", "p1", "compacting"), lead("lead-rests", "p1", "exited"),
    { id: "w-member", alive: true, refs: [{ kind: "project", id: "p1" }], conversation: glance("idle") },
    { id: "t-shell", alive: true, refs: [projectLeadRefOf({ id: "p1" }, "backlog")] },
  ])
  expect(f.asked).toEqual(Array(5).fill({ kind: "project", id: "p1" }))
  expect(f.rested).toEqual([])
})
