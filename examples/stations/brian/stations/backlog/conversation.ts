
import { lines } from "./briefs"
import type { WorkerLaunchRef as WornRef } from "./lib/worker-roster"
import type { Subject } from "./memory"
import { refsOnTicket, type Project } from "./lib/projects"
import type { IdentityChange } from "tend"
import { isSameRef } from "./lib/same-ref"
import { SCHEDULED_SEND_GRANTS } from "./lib/scheduled-send-words"
import type { Held, RetiringSession } from "./lib/session-retirement"

export const SPEC_CONVERSATION = "spec-conversation"

export type ConversationTicket = { id: string; title: string; body: string; url: string | null; project: Project | null }

export type Reading = { repository: string; checkout: string | null }

type Glance = { id: string; alive?: boolean; refs?: readonly WornRef[] }

const NEW = "new:"

const ticketLines = (ticket: ConversationTicket | null) =>
  ticket === null
    ? ["Nothing is filed yet: this is a new ticket, and you draft its title with the person."]
    : [`The ticket is ${ticket.id}: ${ticket.title}.${ticket.url === null ? "" : ` (${ticket.url})`}`, ticket.body.length > 0 && `\n${ticket.body}\n`]

const readingLines = (reading: Reading) =>
  reading.checkout === null
    ? [`No checkout of ${reading.repository} is ready yet: work from the ticket and from what the person tells you, and say so when the code would settle a question.`]
    : [`${reading.repository} is checked out at ${reading.checkout}, your working directory: the default branch, shared READ-ONLY with every other spec conversation and brought up to date under you. Read it; never write, commit, stash, switch branches or run anything that changes a file there.`]

const writeLine = (ticket: ConversationTicket | null) =>
  ticket === null
    ? "- `actions.backlog.writeSpec` with `{title, body?, priority?, spec}`: it files the ticket and posts the spec on it as a comment, specced, in one step, and answers the ticket's id."
    : `- \`actions.backlog.writeSpec\` with \`{id: "${ticket.id}", spec}\`: it posts the spec on the ticket as a comment and marks it specced, in one step.`

export const conversationBrief = (ticket: ConversationTicket | null, reading: Reading) => lines([
  "You are speccing a ticket together with the person reading this conversation. They answer you here; this is an interview, not a job to finish alone.",
  ...ticketLines(ticket),
  ...readingLines(reading),
  "How the interview goes:",
  "1. Understand the problem before any solution: `actions.backlog.read` the ticket and its comments, read the code it touches, and `actions.backlog.search` for duplicates — a duplicate is usually Done; say so.",
  "2. Ask the person with `sessions_ask` — a few questions at a time, only the ones whose answers change the spec — until the problem, the scope, what is out of scope, and how we know it is done are pinned. Ask, don't assume; end your turn after asking.",
  "3. Draft the title and the spec here in the conversation for them to read: what it is, where in the code it lives, the approach, the risks, what it depends on or duplicates, and done-when.",
  "4. When they agree — and not before — write it:",
  writeLine(ticket),
  "5. Then tell them it is specced and the spec is posted on the ticket as a comment, where they can read it. That is the end of the conversation.",
  "Whenever they ask for a change to the ticket itself — the spec in its body, its project, priority, assignee, cycle, estimate, parent or title — make it with `actions.backlog.update` and `{id, patch}` (a new ticket's id is the one writeSpec answered), and say what changed. The patch names a project by its name.",
  "Never write code, never ask for a builder or offer to build it, and never change the ticket through Linear yourself: the Backlog writes.",
])

export const conversationRefs = (ticket: Pick<ConversationTicket, "id" | "url" | "project"> | null, station: string, stamp: string): WornRef[] => {
  if (ticket === null) return [{ kind: SPEC_CONVERSATION, id: `${NEW}${stamp}` }]
  return [{ kind: SPEC_CONVERSATION, id: ticket.id }, ...refsOnTicket(ticket, station)]
}

export const displayNameOf = (ticket: Pick<ConversationTicket, "id"> | null) => (ticket === null ? "Spec · New ticket" : `Spec · ${ticket.id}`)

/** A spec conversation wearing its filed ticket: its name and title, the
 *  ticket's refs in place of the draft's, every other ref it carries kept. */
export const wearingTicket =
  (ticket: ConversationTicket, worn: readonly WornRef[]): IdentityChange =>
  (identity) => ({
    displayName: displayNameOf(ticket),
    subtitle: ticket.title,
    refs: [...worn, ...identity.refs.filter((ref) => ref.kind !== SPEC_CONVERSATION && !worn.some((wearing) => isSameRef(wearing, ref)))],
  })

const conversationRefOf = (session: Glance) => session.refs?.find((ref) => ref.kind === SPEC_CONVERSATION)

export const isSpecConversation = (session: Glance): boolean => conversationRefOf(session) !== undefined

export const conversationOn = (sessions: readonly Glance[], ticket: string): Glance | undefined =>
  sessions.find((session) => conversationRefOf(session)?.id === ticket)

/** Each spec conversation on the board, held for retirement: settled once
 *  its filed ticket is finished. It works read-only in the shared checkout,
 *  so it has no clone of its own to hold unsaved work. */
export const heldSpecConversations = (sessions: readonly (Glance & RetiringSession)[], isFinished: (ticket: string) => boolean): Held[] =>
  sessions.flatMap((session) => {
    const ref = conversationRefOf(session)
    if (ref === undefined) return []
    const isNew = ref.id.startsWith(NEW)
    return [{ session, isSettled: !isNew && isFinished(ref.id), about: isNew ? "a new ticket" : ref.id, clone: null }]
  })

export const conversationsOf = (sessions: readonly Glance[]): ReadonlyMap<string, string> =>
  new Map(sessions.flatMap((session) => {
    const ref = conversationRefOf(session)
    return ref === undefined || ref.id.startsWith(NEW) ? [] : [[ref.id, session.id] as const]
  }))

export const withConversations = (subjects: readonly Subject[], conversations: ReadonlyMap<string, string>): Subject[] =>
  subjects.map((subject) => {
    const { conversation: _, ...rest } = subject
    const standing = conversations.get(subject.ticket.id)
    return standing === undefined ? rest : { ...rest, conversation: standing }
  })

/** A Backlog conversation's grants: the station's `actions` it may call,
 *  and its own session's card, mail and waits. */
export const backlogSessionGrants = (sessionId: string, station: string, actions: readonly string[]) => [
  { operations: actions.map((action) => `actions.${station}.${action}`), resources: ["@action"] },
  { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
  { operations: ["sessions.await"], resources: ["@tool"] },
]

export const conversationGrants = (sessionId: string, station: string) => {
  const [own, ...rest] = backlogSessionGrants(sessionId, station, ["read", "search", "writeSpec", "update", "ticketNote"])
  return [{ ...own!, operations: [...own!.operations, ...SCHEDULED_SEND_GRANTS] }, ...rest]
}
