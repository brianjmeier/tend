import type { SessionPeer, SessionPeerRef, SessionRef } from "tend"

import { lines } from "./briefs"
import { isAmongLeads, LEADS_KIND } from "./lib/lead-ref"
import { backlogSessionGrants } from "./conversation"
import { messageOf } from "./lib/errors"
import { isRecord, isStringArray } from "./lib/decode"
import { restoringReader, saveDurableFile } from "./lib/durable-file"
import { engineFor } from "./lib/rules-engine/table"
import { PROJECT_REF_KIND, projectLeadAmongPeers, projectLeadOf, projectLeadRefsOf, projectLedBy, type Project } from "./lib/projects"
import { PROJECT_CLOSED_ACTION, PROJECT_DESK_ACTION, PROJECT_THREAD_ACTION } from "./project-desk-model"
import { STATUS_BOARD, STATUS_PAGE } from "./project-status"

type ConversationStatus = NonNullable<SessionPeer["glance"]>["status"]

export const PROJECT_LEAD_ACTION = "projectLead"

export const PROJECT_LEAD_SKILL = "project-lead"

const LEAD_ACTIONS = [PROJECT_DESK_ACTION, PROJECT_THREAD_ACTION, PROJECT_CLOSED_ACTION] as const

/** What a project's lead holds: the project's reads on Backlog, and its
 *  own session's card and mail. It watches; it tells only Brian. */
export const projectLeadGrants = (sessionId: string, station: string) => backlogSessionGrants(sessionId, station, LEAD_ACTIONS)

export const projectLeadSkill = (project: Project, station: string): string => lines([
  "---",
  `name: ${PROJECT_LEAD_SKILL}`,
  `description: You are the project lead for ${project.name} in this conversation. Load this skill before you answer Brian: it is what you read, what your board holds, and what is never yours to do.`,
  "---",
  "",
  `# Project lead · ${project.name}`,
  "",
  `You watch one Linear project, ${project.name}, for Brian. The sessions on it are work Brian started: each holds one ticket, on Backlog, Workers or Pull Requests. Your job is to watch that work and tell Brian when to switch into which session, and why.`,
  "",
  "## Your board",
  `- Backlog keeps the page \`${STATUS_PAGE}\` on your board \`${STATUS_BOARD}\`: one row per ticket with its state, its PR, each Worker on it with a link to its session, and its open question, and on top what needs Brian now. Backlog redraws it whenever the project moves.`,
  `- The \`${STATUS_PAGE}\` page is the station's: never redraw, edit or remove it, and keep no timer to refresh it.`,
  "- Put your own notes on a page of your own beside it, such as \"switch into silver-mole: it needs X\". Link each session you name with `data-board-session=\"<session id>\"`, so Brian opens it from the page.",
  "",
  "## What you read",
  `- \`actions.${station}.${PROJECT_DESK_ACTION}\` with \`{project: "${project.id}", tickets: "cached"}\`: the project's open tickets with Linear's status, priority and cycle, the sessions on it with their callsigns, stations and states, and the newest page of the mail among them.`,
  `- \`actions.${station}.${PROJECT_THREAD_ACTION}\` with \`{project: "${project.id}", before}\`: the page of that mail before the \`older\` cursor your last read gave.`,
  `- \`actions.${station}.${PROJECT_CLOSED_ACTION}\` with \`{project: "${project.id}", tickets: "cached"}\`: the project's closed tickets, when what was decided on one matters.`,
  "",
  "## Watch only",
  "- Never message, steer, wake or start a Worker or any other session on the project. What one session learned that matters to another is Brian's to carry: tell him, on your page and in your reply, which session to switch into and what to do there.",
  "- Never write how pull requests are handled into the project's files or docs: that is the Pull Requests station's.",
  "",
  "## Other leads",
  `Other leads, each station's and each project's, are sessions you can ask. Find them with \`sessions.peers\` \`{kind: "${LEADS_KIND}", id: "lead"}\`: each answer's refs say whether it is a station's lead or a project's lead, and which; read it when you need one, never from memory. Ask the Workers, Pull Requests and Backlog leads what their stations do: \`sessions.send\` with \`{id: <callsign>, body, delivery: "steer", when: "now", requestId}\`. You hear its answer once: its own mail if it writes you, otherwise its last message when it rests (Tend mails it, tagged \`talk-back\`). Wait for that instead of reading its transcript. When another lead mails you, answer in your reply and end your turn: Tend carries that reply back to it, so never mail it an answer. Never ask a lead to pass words to its Workers.`,
  "",
  "## What is never yours",
  "A project is not a mandate. It may run for several cycles, and Brian decides what is worked on, by Linear's priority and cycles and by what he starts. Being on a project never means getting through it.",
  "- Never start a ticket, take one, or ask anyone to start one, and never suggest that one be started.",
  "- Never rank the project's tickets or say which one should be worked on after another.",
  "- An unstarted ticket is owed nothing. You may tell Brian that one is affected by what you learned; never that it should be started.",
  "- You hold no other press. When Brian asks for more than watching and telling him, say it is not yours, and that he can grant it to you.",
  "",
])

const leadSkillsOf = (project: Project, station: string) => ({ skills: { [PROJECT_LEAD_SKILL]: projectLeadSkill(project, station) } })

/** A lead's session as a pass spawns it: its project's ref and the lead's
 *  role, its brief as a skill, recorded resting, so its program never
 *  starts until Brian's words or mail wake it. */
export const projectLeadSpawn = (project: Project, station: string) => ({
  displayName: `Lead · ${project.name}`,
  refs: projectLeadRefsOf(project, station),
  resting: { keepAlive: false, ...leadSkillsOf(project, station) },
})

/** A lead's session as Brian's words open it: started, with no words of
 *  its own, so his words are its first turn. */
export const projectLeadAsked = (project: Project, station: string) => ({
  displayName: `Lead · ${project.name}`,
  refs: projectLeadRefsOf(project, station),
  conversation: { keepAlive: false, ...leadSkillsOf(project, station) },
})

const LIVE: readonly ConversationStatus[] = ["running", "waiting", "compacting", "idle"]
const BUSY: readonly ConversationStatus[] = ["running", "waiting", "compacting"]

/** A peer stands, unarchived, with a conversation that is not resting,
 *  failed or stopping. */
export const isLivePeer = (peer: Pick<SessionPeer, "archived" | "glance">): boolean =>
  !peer.archived && peer.glance !== null && LIVE.includes(peer.glance.status)

const isLiveMember = (peer: SessionPeer): boolean => projectLedBy(peer.refs) === null && isLivePeer(peer)

export type LeadGlance = { readonly id: string; readonly alive: boolean; readonly refs?: readonly SessionRef[]; readonly conversation?: { readonly status: ConversationStatus } }

/** The projects whose peers were live at the last pass, kept across
 *  restarts. */
export type LeadLives = {
  readonly read: () => Promise<ReadonlySet<string>>
  readonly write: (live: ReadonlySet<string>) => Promise<void>
}

export type LeadLife = {
  readonly peers: (ref: SessionPeerRef) => Promise<readonly SessionPeer[]>
  readonly spawn: (project: Project) => Promise<void>
  readonly rest: (id: string) => Promise<void>
  readonly wear: (id: string) => Promise<void>
  readonly log: (line: string) => void
  readonly lives: LeadLives
}

const LIVES_VERSION = 1 as const

type LivesFile = { readonly version: typeof LIVES_VERSION; readonly live: readonly string[] }

const livesOf = (path: string) => (raw: unknown): LivesFile => {
  if (!isRecord(raw) || raw.version !== LIVES_VERSION || !isStringArray(raw.live)) throw new Error(`The project lives at ${path} do not read as a list of projects.`)
  return { version: LIVES_VERSION, live: raw.live }
}

/** The projects live at the last pass, in the file at `path`. A torn file
 *  is read from its backup, or starts empty, said to `log`. */
export const leadLivesFile = (path: string, log: (line: string) => void): LeadLives => {
  const read = restoringReader(path, { decode: livesOf(path), missing: (): LivesFile => ({ version: LIVES_VERSION, live: [] }) }, log)
  return {
    read: async () => new Set((await read()).live),
    write: (live) => saveDurableFile<LivesFile>(path, { version: LIVES_VERSION, live: [...live] }),
  }
}

/** The project's lead as a pass finds it: none, one of Backlog's own in
 *  its state, or one standing on another station, which Backlog never rests. */
type LeadStanding = { readonly kind: "none" } | { readonly kind: "idle"; readonly id: string } | { readonly kind: "busy" } | { readonly kind: "away" } | { readonly kind: "elsewhere" }

const standingOf = (lead: LeadGlance): LeadStanding => {
  const status = lead.conversation?.status
  if (!lead.alive || status === undefined) return { kind: "away" }
  if (status === "idle") return { kind: "idle", id: lead.id }
  return BUSY.includes(status) ? { kind: "busy" } : { kind: "away" }
}

type Peers = "live" | "none live" | "unread"

type PeersRead = { readonly kind: "read"; readonly peers: readonly SessionPeer[] } | { readonly kind: "unread" }

type LeadFacts = { readonly project: Project | null; readonly wasLive: boolean; readonly peers: Peers; readonly lead: LeadStanding }

type LeadMove = { readonly act: { readonly kind: "spawn"; readonly project: Project } | { readonly kind: "rest"; readonly id: string } | { readonly kind: "stand" }; readonly remembered: boolean }

const leads = engineFor<LeadFacts>()

const firstLivePeer = leads.check("first live peer", "no peer of the project went live since the last pass", (f) => f.peers === "live" && !f.wasLive)
const lastLivePeerGone = leads.check("last live peer gone", "the project's last live peer did not go since the last pass", (f) => f.peers === "none live" && f.wasLive)

const LEAD_LIFE = leads.table<LeadMove>([
  leads.branch("keeps what it knew", [
    leads.check("peers unread", "the project's peers were read", (f) => f.peers === "unread"),
  ], (f) => ({ act: { kind: "stand" }, remembered: f.wasLive })),
  leads.branch("spawns a resting lead", [
    firstLivePeer,
    leads.check("no lead standing", "the project's lead stands", (f) => f.lead.kind === "none"),
    leads.guard("known project", "the index names no such project", (f): f is LeadFacts & { project: Project } => f.project !== null),
  ], (f) => ({ act: { kind: "spawn", project: f.project }, remembered: true })),
  leads.branch("rests the lead", [
    lastLivePeerGone,
    leads.guard("lead idle", "the lead is not standing idle", (f): f is LeadFacts & { lead: { kind: "idle"; id: string } } => f.lead.kind === "idle"),
  ], (f) => ({ act: { kind: "rest", id: f.lead.id }, remembered: false })),
  leads.branch("waits for a busy lead", [
    lastLivePeerGone,
    leads.check("lead busy", "the lead is not at work, asking or compacting", (f) => f.lead.kind === "busy"),
  ], () => ({ act: { kind: "stand" }, remembered: true })),
], leads.otherwise("stands", (f) => ({ act: { kind: "stand" }, remembered: f.peers === "live" })))

const isSameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((id) => b.has(id))

const followed = (projects: readonly Project[], wereLive: ReadonlySet<string>, sessions: readonly LeadGlance[]): string[] =>
  [...new Set([...projects.map((project) => project.id), ...wereLive, ...sessions.flatMap((session) => projectLedBy(session.refs ?? []) ?? [])])]

const peersOf = (life: LeadLife, id: string): Promise<PeersRead> =>
  life.peers({ kind: PROJECT_REF_KIND, id }).then((peers): PeersRead => ({ kind: "read", peers }), (): PeersRead => ({ kind: "unread" }))

const livenessOf = (read: PeersRead): Peers => {
  if (read.kind === "unread") return "unread"
  return read.peers.some(isLiveMember) ? "live" : "none live"
}

const leadStandingOf = (sessions: readonly LeadGlance[], read: PeersRead, id: string): LeadStanding => {
  const own = projectLeadOf(sessions, id)
  if (own !== null) return standingOf(own)
  return read.kind === "read" && projectLeadAmongPeers(read.peers, id) !== null ? { kind: "elsewhere" } : { kind: "none" }
}

const moved = async (life: LeadLife, act: LeadMove["act"]): Promise<void> => {
  if (act.kind === "spawn") await life.spawn(act.project)
  if (act.kind === "rest") await life.rest(act.id)
}

/** What a pass saw of a project: its lead's session, on Backlog or among
 *  its peers, and its peers when they were read. */
export type LeadSeen = { readonly project: string; readonly lead: string | null; readonly peers: readonly SessionPeer[] | null }

const leadSeenOf = (sessions: readonly LeadGlance[], read: PeersRead, id: string): LeadSeen => {
  const peers = read.kind === "read" ? read.peers : null
  const lead = projectLeadOf(sessions, id)?.id ?? (peers === null ? null : projectLeadAmongPeers(peers, id)?.id ?? null)
  return { project: id, lead, peers }
}

/** Each project's lead as the station holds it: the one a pass saw, else
 *  the one it held while that one still stands, unarchived. */
export const leadsHeld = async (held: ReadonlyMap<string, string>, seen: readonly LeadSeen[], stands: (id: string) => Promise<boolean>): Promise<Map<string, string>> => {
  const next = new Map<string, string>()
  for (const project of new Set([...held.keys(), ...seen.map((one) => one.project)])) {
    const lead = seen.find((one) => one.project === project)?.lead ?? null
    const kept = held.get(project)
    if (lead !== null) next.set(project, lead)
    else if (kept !== undefined && (await stands(kept))) next.set(project, kept)
  }
  return next
}

/** A project's lead follows its peers: when its first peer goes live and
 *  no lead stands, on Backlog or wherever its peers show it, a resting lead
 *  is spawned; when its last live peer goes, an idle lead of Backlog's is
 *  rested, and a busy one once it stands idle. Nothing here prompts, mails
 *  or revives a session. It answers what it saw of each project. */
export const tendLeads = async (life: LeadLife, projects: readonly Project[], sessions: readonly LeadGlance[]): Promise<readonly LeadSeen[]> => {
  for (const lead of sessions.filter((session) => session.alive && projectLedBy(session.refs ?? []) !== null && !isAmongLeads(session.refs ?? []))) {
    await life.wear(lead.id).catch((error: unknown) => life.log(`project lead ${lead.id} could not wear the leads ref: ${messageOf(error)}`))
  }
  const wereLive = await life.lives.read()
  const remembered = new Set<string>()
  const seen: LeadSeen[] = []
  for (const id of followed(projects, wereLive, sessions)) {
    const read = await peersOf(life, id)
    seen.push(leadSeenOf(sessions, read, id))
    const facts = { project: projects.find((project) => project.id === id) ?? null, wasLive: wereLive.has(id), peers: livenessOf(read), lead: leadStandingOf(sessions, read, id) }
    const move = leads.show(LEAD_LIFE, facts).value
    await moved(life, move.act)
    if (move.remembered) remembered.add(id)
  }
  if (!isSameSet(remembered, wereLive)) await life.lives.write(remembered)
  return seen
}
