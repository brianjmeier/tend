import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SessionPeer, SessionPeerRef } from "tend"

import { R16_UNSAID } from "../../testing/r16-fence"
import { projectLeadRefsOf, type Project } from "./lib/projects"
import { isLivePeer, leadLivesFile, PROJECT_LEAD_SKILL, projectLeadGrants, projectLeadSkill, projectLeadSpawn, tendLeads, type LeadGlance } from "./project-lead"

const DEADLINES = { id: "p1", name: "Deadlines" }
const DIGEST = { id: "p2", name: "Digest" }

const peer = (id: string, over: Partial<SessionPeer> = {}): SessionPeer => ({
  id, callsign: `called-${id}`, displayName: id, subtitle: null, refs: [{ kind: "project", id: "p1" }], station: { id: "workers", name: "Workers" }, archived: false,
  glance: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
  ...over,
})

const glance = (status: NonNullable<SessionPeer["glance"]>["status"]) => ({ program: "pi", status, revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } })

const lead = (id: string, project: string, status: NonNullable<SessionPeer["glance"]>["status"], alive = status !== "exited"): LeadGlance => ({ id, alive, refs: projectLeadRefsOf({ id: project }, "backlog"), conversation: glance(status) })

const leadPeer = (id: string, project: string): SessionPeer => peer(id, { refs: projectLeadRefsOf({ id: project }, "backlog"), station: { id: "backlog", name: "Backlog" }, glance: glance("idle") })

const world = (peersOf: Record<string, readonly SessionPeer[] | "unread">, wereLive: readonly string[] = []) => {
  const asked: SessionPeerRef[] = []
  const spawned: string[] = []
  const rested: string[] = []
  const wore: string[] = []
  const logged: string[] = []
  const remembered: { live: ReadonlySet<string> } = { live: new Set(wereLive) }
  return {
    asked, spawned, rested, wore, logged, remembered, peersOf,
    life: {
      peers: async (ref: SessionPeerRef) => {
        asked.push(ref)
        const read = peersOf[ref.id]
        if (read === "unread") throw new Error("the daemon did not answer")
        return read ?? []
      },
      spawn: async (project: Project) => { spawned.push(project.id) },
      rest: async (id: string) => { rested.push(id) },
      wear: async (id: string) => { if (id === "lead-throws") throw new Error("identity moved"); wore.push(id) },
      log: (line: string) => { logged.push(line) },
      lives: { read: async () => remembered.live, write: async (live: ReadonlySet<string>) => { remembered.live = live } },
    },
  }
}


test("the lead's brief names its project and what it reads and tells, and carries the fence: no ticket is started, ranked or owed, and Brian decides what is worked on", () => {
  const brief = projectLeadSkill(DEADLINES, "backlog")
  expect(brief).toContain("Deadlines")
  expect(brief).toContain("`actions.backlog.projectDesk` with `{project: \"p1\", tickets: \"cached\"}`")
  expect(brief).toContain("`actions.backlog.projectThread`")
  expect(brief).toContain("`actions.backlog.ticketNote`")
  expect(brief).toContain("`sessions.send`")
  expect(brief).toContain("`delivery: \"steer\", when: \"now\"`")
  expect(brief).toContain("send `when: \"running\"`, so you never wake it. Refused, it is not running: leave a ticket note on its ticket instead.")
  expect(brief).toContain("Brian decides what is worked on")
  expect(brief).toContain("Each session's ticket is its own scope")
  expect(brief).toContain("never that it should be started")
  expect(brief).toContain("don't restate what happens to a PR after it opens; Workers already know. Write \"open it as a draft and call done\".")
  expect(brief).not.toMatch(R16_UNSAID)
})

test("the lead holds the project's reads and ticket notes on Backlog and its own session's mail, and no press that starts, specs, delegates, files or changes work", () => {
  const grants = projectLeadGrants("lead-1", "backlog")
  expect(grants).toEqual([
    { operations: ["actions.backlog.ticketNote", "actions.backlog.projectDesk", "actions.backlog.projectThread", "actions.backlog.projectClosed"], resources: ["@action"] },
    { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: ["lead-1"] },
    { operations: ["sessions.await"], resources: ["@tool"] },
  ])
  const operations = grants.flatMap((grant) => grant.operations)
  expect(operations.filter((operation) => /start|spec|delegate|collaborate|create|split|update|comment|post|open|report|spawn|revive|prompt|requests\.|actions\.workers|actions\.prs/i.test(operation))).toEqual([])
})

test("a lead is spawned resting, wearing its project's ref and the lead's role, with its brief as a skill: its program never starts", () => {
  expect(projectLeadSpawn(DEADLINES, "backlog")).toEqual({
    displayName: "Lead · Deadlines",
    refs: [
      { kind: "project", id: "p1", target: { station: "backlog", desk: "project:p1" } },
      { kind: "project-lead", id: "p1", target: { station: "backlog", desk: "project:p1" } },
      { kind: "leads", id: "lead" },
    ],
    resting: { keepAlive: false, skills: { [PROJECT_LEAD_SKILL]: projectLeadSkill(DEADLINES, "backlog") } },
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

test("a project's first live peer brings it a lead, once; a second pass, a standing lead or a project nobody works brings none", async () => {
  const f = world({ p1: [peer("w-builder")], p2: [peer("w-rests", { glance: glance("exited") })] })
  await tendLeads(f.life, [DEADLINES, DIGEST], [])
  expect(f.spawned).toEqual(["p1"])
  expect([...f.remembered.live]).toEqual(["p1"])
  await tendLeads(f.life, [DEADLINES, DIGEST], [])
  expect(f.spawned).toEqual(["p1"])
  const g = world({ p1: [peer("w-builder"), leadPeer("lead-p1", "p1")] })
  await tendLeads(g.life, [DEADLINES], [lead("lead-p1", "p1", "exited")])
  expect(g.spawned).toEqual([])
  expect(g.rested).toEqual([])
  expect([...g.remembered.live]).toEqual(["p1"])
})

test("the lead is no live peer of its own project: a lead alone keeps no project live", async () => {
  const f = world({ p1: [leadPeer("lead-p1", "p1")] }, ["p1"])
  await tendLeads(f.life, [DEADLINES], [lead("lead-p1", "p1", "idle")])
  expect(f.rested).toEqual(["lead-p1"])
  expect([...f.remembered.live]).toEqual([])
})

test("an archived lead is not brought back while its project stays live; the next first live peer brings a new one", async () => {
  const f = world({ p1: [peer("w-builder")] }, ["p1"])
  await tendLeads(f.life, [DEADLINES], [])
  expect(f.spawned).toEqual([])
  f.peersOf.p1 = [peer("w-builder", { glance: glance("exited") })]
  await tendLeads(f.life, [DEADLINES], [])
  expect(f.spawned).toEqual([])
  f.peersOf.p1 = [peer("w-builder")]
  await tendLeads(f.life, [DEADLINES], [])
  expect(f.spawned).toEqual(["p1"])
})

test("an idle lead rests when its project's last live peer goes, and not before", async () => {
  const f = world({ p1: [peer("w-builder")] }, ["p1"])
  await tendLeads(f.life, [DEADLINES], [lead("lead-p1", "p1", "idle")])
  expect(f.rested).toEqual([])
  f.peersOf.p1 = [peer("w-builder", { glance: glance("exited") }), peer("w-old", { archived: true })]
  await tendLeads(f.life, [DEADLINES], [lead("lead-p1", "p1", "idle")])
  expect(f.rested).toEqual(["lead-p1"])
  expect([...f.remembered.live]).toEqual([])
})

test("a lead Brian talks to while no peer is live is never rested by a pass: nothing went from live to not", async () => {
  const f = world({ p1: [peer("w-rests", { glance: glance("exited") })] })
  for (const status of ["running", "idle", "idle"] as const) await tendLeads(f.life, [DEADLINES], [lead("lead-p1", "p1", status)])
  expect(f.rested).toEqual([])
  expect(f.spawned).toEqual([])
})

test("a lead at work, asking Brian or compacting when the last peer goes is left alone, and rests once it stands idle", async () => {
  const f = world({ p1: [] }, ["p1"])
  for (const status of ["running", "waiting", "compacting"] as const) await tendLeads(f.life, [DEADLINES], [lead("lead-p1", "p1", status)])
  expect(f.rested).toEqual([])
  expect([...f.remembered.live]).toEqual(["p1"])
  await tendLeads(f.life, [DEADLINES], [lead("lead-p1", "p1", "idle")])
  expect(f.rested).toEqual(["lead-p1"])
  expect([...f.remembered.live]).toEqual([])
})

test("a lead standing on another station is found among the project's peers: no second lead is spawned for it, and Backlog never rests what it does not hold", async () => {
  const moved = { ...leadPeer("lead-p1", "p1"), station: { id: "workers", name: "Workers" } }
  const f = world({ p1: [peer("w-builder"), moved] })
  await tendLeads(f.life, [DEADLINES], [])
  expect(f.spawned).toEqual([])
  f.peersOf.p1 = [peer("w-builder", { glance: glance("exited") }), moved]
  await tendLeads(f.life, [DEADLINES], [])
  expect(f.rested).toEqual([])
  expect([...f.remembered.live]).toEqual([])
  const archived = world({ p1: [peer("w-builder"), { ...moved, archived: true }] })
  await tendLeads(archived.life, [DEADLINES], [])
  expect(archived.spawned).toEqual(["p1"])
})

test("a resting lead, a terminal wearing the role, or a member is never rested, and a pass starts nothing else", async () => {
  const f = world({ p1: [] }, ["p1"])
  await tendLeads(f.life, [DEADLINES], [lead("lead-rests", "p1", "exited")])
  const g = world({ p1: [] }, ["p1"])
  await tendLeads(g.life, [DEADLINES], [{ id: "t-shell", alive: true, refs: projectLeadRefsOf({ id: "p1" }, "backlog") }, { id: "w-member", alive: true, refs: [{ kind: "project", id: "p1" }], conversation: glance("idle") }])
  expect([...f.rested, ...g.rested, ...f.spawned, ...g.spawned]).toEqual([])
  expect([...f.remembered.live, ...g.remembered.live]).toEqual([])
})

test("a project no longer in the index is still followed while remembered live, so its lead rests when its peers go", async () => {
  const f = world({ p1: [] }, ["p1"])
  await tendLeads(f.life, [], [lead("lead-p1", "p1", "idle")])
  expect(f.asked).toEqual([{ kind: "project", id: "p1" }])
  expect(f.rested).toEqual(["lead-p1"])
})

test("a project whose peers cannot be read keeps what the last pass knew, and its lead is neither spawned nor rested", async () => {
  const f = world({ p1: "unread", p2: "unread" }, ["p1"])
  await tendLeads(f.life, [DEADLINES, DIGEST], [lead("lead-p1", "p1", "idle")])
  expect([...f.spawned, ...f.rested]).toEqual([])
  expect([...f.remembered.live]).toEqual(["p1"])
})

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

test("torn project lives are read from their backup, and with no readable backup they start empty and say so once, so a pass never stalls on them", async () => {
  const root = mkdtempSync(join(tmpdir(), "backlog-project-lives-"))
  roots.push(root)
  const path = join(root, "backlog.project-lives.json")
  const lines: string[] = []
  const lives = leadLivesFile(path, (line) => lines.push(line))
  await lives.write(new Set(["p1"]))
  await lives.write(new Set(["p1", "p2"]))
  writeFileSync(path, "{ torn")
  expect([...(await lives.read())]).toEqual(["p1"])
  writeFileSync(path, "{ torn")
  writeFileSync(`${path}.bak`, "{ torn")
  const f = world({ p1: [peer("w-builder")] })
  await tendLeads({ ...f.life, lives }, [DEADLINES], [])
  expect(f.spawned).toEqual(["p1"])
  expect([...(await lives.read())]).toEqual(["p1"])
  expect(lines).toHaveLength(2)
})

test("the lead's brief says how to find the other leads, mail them and wait for talk-back, and keeps its reach to its own project", () => {
  const brief = projectLeadSkill(DEADLINES, "backlog")
  expect(brief).toContain("## Other leads")
  expect(brief).toContain('`sessions.peers` `{kind: "leads", id: "lead"}`')
  expect(brief).toContain("station's lead or a project's lead")
  expect(brief).toContain("Ask the Workers, Pull Requests and Backlog leads for what their stations do")
  expect(brief).toContain("Tend carries that reply back to it, so never mail it an answer")
  expect(brief).toContain("Mail only your project's sessions and other leads; never another project's Workers: ask that project's lead.")
  expect(brief).toContain("Never start a ticket, take one")
})

test("a lead standing without the shared leads ref, or still wearing the retired one, is moved onto it by the pass; one that wears it is left alone", async () => {
  const f = world({ p1: [peer("w-builder")] }, ["p1"])
  const bare = { id: "lead-old", alive: true, refs: [{ kind: "project", id: "p1" }, { kind: "project-lead", id: "p1" }], conversation: glance("idle") }
  const retired = { id: "lead-retired", alive: true, refs: [...projectLeadRefsOf({ id: "p2" }, "backlog").slice(0, 2), { kind: "station-leads", id: "lead" }], conversation: glance("idle") }
  await tendLeads(f.life, [DEADLINES, DIGEST], [bare, retired, lead("lead-p3", "p3", "idle")])
  expect(f.wore).toEqual(["lead-old", "lead-retired"])
})

test("a lead whose wearing throws is logged and passed over: the other leads are moved and the pass still rests and follows", async () => {
  const f = world({ p1: [], p2: [peer("w-builder")] }, ["p1"])
  const bare = (id: string, project: string, alive = true) => ({ id, alive, refs: [{ kind: "project", id: project }, { kind: "project-lead", id: project }], conversation: glance("idle") })
  await tendLeads(f.life, [DEADLINES, DIGEST], [bare("lead-throws", "p1"), bare("lead-dead", "p3", false), bare("lead-ok", "p4"), lead("lead-p1", "p1", "idle")])
  expect(f.wore).toEqual(["lead-ok"])
  expect(f.logged).toEqual(["project lead lead-throws could not wear the leads ref: identity moved"])
  expect(f.spawned).toEqual(["p2"])
})
