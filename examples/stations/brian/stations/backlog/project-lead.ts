import type { SessionPeer, SessionPeerRef, SessionRef } from "tend"

import { lines } from "./briefs"
import { engineFor } from "./lib/rules-engine/table"
import { PROJECT_REF_KIND, projectLeadRefOf, projectLedBy, type Project } from "./lib/projects"
import { PROJECT_DESK_ACTION, PROJECT_THREAD_ACTION } from "./project-desk-model"

type ConversationStatus = NonNullable<SessionPeer["glance"]>["status"]

export const PROJECT_LEAD_ACTION = "projectLead"

export const PROJECT_LEAD_SKILL = "project-lead"

const LEAD_ACTIONS = ["ticketNote", PROJECT_DESK_ACTION, PROJECT_THREAD_ACTION] as const

/** What a project's lead holds: the project's reads and ticket notes on
 *  Backlog, and its own session's card and mail. Mail to any session is
 *  every agent's own reach. */
export const projectLeadGrants = (sessionId: string, station: string) => [
  { operations: LEAD_ACTIONS.map((action) => `actions.${station}.${action}`), resources: ["@action"] },
  { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
  { operations: ["sessions.await"], resources: ["@tool"] },
]

export const projectLeadSkill = (project: Project, station: string): string => lines([
  "---",
  `name: ${PROJECT_LEAD_SKILL}`,
  `description: You are the project lead for ${project.name} in this conversation. Load this skill before you answer Brian: it is what you read, whom you tell, and what is never yours to do.`,
  "---",
  "",
  `# Project lead · ${project.name}`,
  "",
  `You watch one Linear project, ${project.name}, for Brian. The sessions on it are work Brian started: each holds one ticket, on Backlog, Workers or Pull Requests. Your job is to keep that work consistent with itself as the sessions learn things, and to answer Brian about the project.`,
  "",
  "## What you read",
  `- \`actions.${station}.${PROJECT_DESK_ACTION}\` with \`{project: "${project.id}"}\`: the project's tickets with Linear's status, priority and cycle, the sessions on it with their callsigns, stations and states, and the newest page of the mail among them.`,
  `- \`actions.${station}.${PROJECT_THREAD_ACTION}\` with \`{project: "${project.id}", before}\`: the page of that mail before the \`older\` cursor your last read gave.`,
  "",
  "## Whom you tell",
  "- `sessions.send` to a session on the project, by its callsign, with `delivery: \"steer\"`, when what one session learned changes how another does its own ticket. Use `delivery: \"queue\"` only when the words cannot change work in flight. Say what changed and why it matters to that ticket.",
  `- \`actions.${station}.ticketNote\` with \`{ticket, body}\` for a ticket no session works now: Backlog hands it to whoever holds the ticket when they next run, or leaves it on the ticket in Linear for whoever Brian later starts on it.`,
  "",
  "## What is never yours",
  "A project is not a mandate. It may run for several cycles, and Brian decides what is worked on, by Linear's priority and cycles and by what he starts. Being on a project never means getting through it.",
  "- Never start a ticket, take one, or ask anyone to start one, and never suggest that one be started.",
  "- Never rank the project's tickets or say which one should be worked on after another.",
  "- Each session's ticket is its own scope. Your words may change how a session does its ticket, never add a ticket to it, and never urge it to hurry or to be done.",
  "- An unstarted ticket is owed nothing. You may tell Brian that one is affected by what you learned, and leave a ticket note on it; never that it should be started.",
  "- You hold no other press. When Brian asks for more than reading, telling and ticket notes, say it is not yours, and that he can grant it to you.",
  "",
])

/** A lead's session as Backlog spawns it: its lead ref alone, its brief as
 *  a skill, and no words of Backlog's. */
export const projectLeadSpawn = (project: Project, station: string) => ({
  displayName: `Lead · ${project.name}`,
  refs: [projectLeadRefOf(project, station)],
  conversation: { skills: { [PROJECT_LEAD_SKILL]: projectLeadSkill(project, station) } },
})

const LIVE: readonly ConversationStatus[] = ["running", "waiting", "compacting", "idle"]

/** A peer stands, unarchived, with a conversation that is not resting,
 *  failed or stopping. */
export const isLivePeer = (peer: Pick<SessionPeer, "archived" | "glance">): boolean =>
  !peer.archived && peer.glance !== null && LIVE.includes(peer.glance.status)

export type LeadGlance = { readonly id: string; readonly alive: boolean; readonly refs?: readonly SessionRef[]; readonly conversation?: { readonly status: ConversationStatus } }

export type LeadLife = {
  readonly peers: (ref: SessionPeerRef) => Promise<readonly SessionPeer[]>
  readonly rest: (id: string) => Promise<void>
}

type LeadFacts = { readonly alive: boolean; readonly status: ConversationStatus | null; readonly livePeers: number }

const leads = engineFor<LeadFacts>()

const LEAD_LIFE = leads.table<"rest" | "stand">([
  leads.branch("rests", [
    leads.check("standing idle", "the lead is at work, asking, compacting or resting already", (f) => f.alive && f.status === "idle"),
    leads.check("no live peer", "a peer of its project is live", (f) => f.livePeers === 0),
  ], () => "rest"),
], leads.otherwise("stands", () => "stand"))

const ledOf = (session: LeadGlance): { readonly session: LeadGlance; readonly project: string }[] => {
  const project = projectLedBy(session.refs ?? [])
  return project === null ? [] : [{ session, project }]
}

/** Each lead among `sessions` that stands idle while no peer of its
 *  project is live is rested. Nothing here starts, wakes or speaks to a
 *  session. */
export const restLeadsWithNoLivePeer = async (life: LeadLife, sessions: readonly LeadGlance[]): Promise<void> => {
  for (const { session, project } of sessions.flatMap(ledOf)) {
    const livePeers = (await life.peers({ kind: PROJECT_REF_KIND, id: project })).filter(isLivePeer).length
    const facts = { alive: session.alive, status: session.conversation?.status ?? null, livePeers }
    if (leads.show(LEAD_LIFE, facts).value === "rest") await life.rest(session.id)
  }
}
