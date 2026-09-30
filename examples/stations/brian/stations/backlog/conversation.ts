// conversation.ts — a spec conversation: a session of Backlog's own that specs one ticket WITH Brian — New ticket, Spec with me, or another station's `file-and-spec` — beside the background spec lane, never instead of it. Its end is the spec written and visible on the ticket: it never starts the ticket (ruling 6, 2026-09-30). What it is told, what it wears (the ref that names it one of these, and its ticket's once there is one), what it may call, and which one already stands on a ticket. Pure: no Tend import, nothing that reaches node.

import type { Ref, Subject } from "./memory"

/** The ref every spec conversation wears: its id is the ticket's, or `new:<stamp>` before one is filed. */
export const SPEC_CONVERSATION = "spec-conversation"

export type ConversationTicket = { id: string; title: string; body: string; url: string | null }

/** What the conversation starts from: a ticket already filed, or nothing yet; `notes` are the words it was opened with. */
export type Seed = { ticket: ConversationTicket | null; notes: string }

/** Where it reads the repository: the shared read-only checkout, or none yet. */
export type Reading = { repository: string; checkout: string | null }

type WornRef = { kind: string; id: string; url?: string; target?: { context: string; desk: string } }
type Glance = { id: string; alive?: boolean; refs?: readonly WornRef[] }

const NEW = "new:"

const lines = (parts: Array<string | false>) => parts.filter((part): part is string => part !== false).join("\n")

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

export const conversationBrief = (seed: Seed, reading: Reading) => lines([
  "You are speccing a ticket together with the person reading this conversation. They answer you here; this is an interview, not a job to finish alone.",
  ...ticketLines(seed.ticket),
  seed.notes.length > 0 && `What they said when they opened it:\n\n${seed.notes}\n`,
  ...readingLines(reading),
  "How the interview goes:",
  "1. Understand the problem before any solution: `actions.backlog.read` the ticket and its comments, read the code it touches, and `actions.backlog.search` for duplicates — a duplicate is usually Done; say so.",
  "2. Ask the person — a few questions at a time, only the ones whose answers change the spec — until the problem, the scope, what is out of scope, and how we know it is done are pinned. Ask, don't assume; end your turn after asking.",
  "3. Draft the title and the spec here in the conversation for them to read: what it is, where in the code it lives, the approach, the risks, what it depends on or duplicates, and done-when.",
  "4. When they agree — and not before — write it:",
  writeLine(seed.ticket),
  "5. Then tell them it is specced and the spec is posted on the ticket as a comment, where they can read it. That is the end of the conversation.",
  "Never write code, never ask for a builder or offer to build it, and never change the ticket through Linear yourself: the Backlog writes.",
])

/** The conversation's ref, and — once it has a ticket — the ticket's, targeting this desk so the sidebar nests the session under the row. */
export const conversationRefs = (ticket: Pick<ConversationTicket, "id" | "url"> | null, context: string, stamp: string): WornRef[] => {
  if (ticket === null) return [{ kind: SPEC_CONVERSATION, id: `${NEW}${stamp}` }]
  const ticketRef: Ref = { kind: "ticket", id: ticket.id, ...(ticket.url === null ? {} : { url: ticket.url }) }
  return [{ kind: SPEC_CONVERSATION, id: ticket.id }, { ...ticketRef, target: { context, desk: ticket.id } }]
}

export const displayNameOf = (ticket: Pick<ConversationTicket, "id"> | null) => (ticket === null ? "Spec · New ticket" : `Spec · ${ticket.id}`)

const conversationRefOf = (session: Glance) => session.refs?.find((ref) => ref.kind === SPEC_CONVERSATION)

export const isSpecConversation = (session: Glance): boolean => conversationRefOf(session) !== undefined

/** The spec conversation already on a ticket, if one stands. */
export const conversationOn = (sessions: readonly Glance[], ticket: string): Glance | undefined =>
  sessions.find((session) => conversationRefOf(session)?.id === ticket)

/** The spec conversation standing on each ticket, by the ticket's id: one not yet on a ticket stands on none. */
export const conversationsOf = (sessions: readonly Glance[]): ReadonlyMap<string, string> =>
  new Map(sessions.flatMap((session) => {
    const ref = conversationRefOf(session)
    return ref === undefined || ref.id.startsWith(NEW) ? [] : [[ref.id, session.id] as const]
  }))

/** The subjects with the conversation standing on each. */
export const withConversations = (subjects: readonly Subject[], conversations: ReadonlyMap<string, string>): Subject[] =>
  subjects.map((subject) => {
    const { conversation: _, ...rest } = subject
    const standing = conversations.get(subject.ticket.id)
    return standing === undefined ? rest : { ...rest, conversation: standing }
  })

/** What a spec conversation may reach: Backlog's reads and its one write, and its own session. Everything else is refused by the daemon. */
export const conversationGrants = (sessionId: string, context: string) => [
  { operations: ["read", "search", "writeSpec"].map((action) => `actions.${context}.${action}`), resources: ["@action"] },
  { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
  { operations: ["sessions.await"], resources: ["@tool"] },
]
