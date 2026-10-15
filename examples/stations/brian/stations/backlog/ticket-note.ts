import { createHash } from "node:crypto"

import type { SessionPeer, StationRequest } from "tend"

import { isRecord, isString } from "./lib/decode"
import { messageOf } from "./lib/errors"
import { settleOnce, type Answer, type RequestPass } from "./lib/request-pass"
import { engineFor } from "./lib/rules-engine/table"
import type { Ticket } from "./sources/contract"

export const TICKET_NOTE = "ticket-note"

export type TicketNote = { ticket: string; from: string; body: string }

export type Noted = { outcome: "mailed"; to: readonly string[] } | { outcome: "commented"; ticket: string }

export type NoteStanding =
  | { kind: "answered"; answer: Answer<Noted> }
  | { kind: "held"; for: readonly string[] }
  | { kind: "pending"; why: string }

export type NoteWorld = {
  source: string
  holders: (ticket: string) => Promise<readonly SessionPeer[]>
  projectOf: (callsign: string) => Promise<string | null>
  read: (ticket: string) => Promise<Ticket>
  comment: (ticket: string, text: string) => Promise<string>
  mail: (to: SessionPeer, body: string, requestId: string) => Promise<void>
}

const isWords = (value: unknown): value is string => isString(value) && value.trim() !== ""

export const ticketKeyOf = (ticket: string): string => ticket.trim().toUpperCase()

export const decodeTicketNote = (input: unknown): TicketNote | null =>
  isRecord(input) && isWords(input.ticket) && isWords(input.from) && isWords(input.body)
    ? { ticket: ticketKeyOf(input.ticket), from: input.from, body: input.body }
    : null

export const noteIdOf = (sessionId: string, note: TicketNote): string =>
  `note-${createHash("sha256").update(JSON.stringify([sessionId, note.ticket, note.body])).digest("hex").slice(0, 32)}`

const markerOf = (id: string) => `<!-- tend-backlog-note:${id} -->`

const signatureOf = (from: string, project: string | null) => (project === null ? `— ${from}, through Tend` : `— ${from}, on ${project}, through Tend`)

const commentOf = (id: string, note: TicketNote, project: string | null) => [note.body, "", signatureOf(note.from, project), "", markerOf(id)].join("\n")

const mailOf = (note: TicketNote) => `${note.from} left a note on ${note.ticket}, which you hold:\n\n${note.body}`

type Read = { kind: "read"; ticket: Ticket } | { kind: "unread"; why: string } | { kind: "unasked" }

type Facts = { id: string; note: TicketNote; source: string; working: readonly SessionPeer[]; waiting: readonly SessionPeer[]; read: Read }

type Step =
  | { kind: "answer"; noted: Noted }
  | { kind: "mail"; to: readonly SessionPeer[] }
  | { kind: "retry"; why: string }
  | { kind: "hold"; for: readonly SessionPeer[] }
  | { kind: "comment"; ticket: Ticket }
  | { kind: "refuse"; why: string }

const WORKING: readonly string[] = ["running", "compacting"]

const isOtherHolder = (peer: SessionPeer, from: string): boolean => !peer.archived && peer.callsign !== from

const isWorking = (peer: SessionPeer): boolean => peer.glance !== null && WORKING.includes(peer.glance.status)

const isNoted = (f: Facts): boolean => f.read.kind === "read" && (f.read.ticket.comments ?? []).some((comment) => comment.body.includes(markerOf(f.id)))

const whyUnread = (read: Read): string => (read.kind === "unread" ? read.why : "")

const UNASKED: Read = { kind: "unasked" }

const notes = engineFor<Facts>()

const NOTE = notes.table<Step>([
  notes.branch("noted", [notes.check("isNoted", "no comment on the ticket carries this note", isNoted)], (f) => ({ kind: "answer", noted: { outcome: "commented", ticket: f.note.ticket } })),
  notes.branch("worked", [notes.check("isWorked", "no working session holds the ticket", (f) => f.working.length > 0), notes.check("isChecked", "the ticket could not be read for this note's comment", (f) => f.read.kind === "read")], (f) => ({ kind: "mail", to: f.working })),
  notes.branch("unchecked", [notes.check("isWorked", "no working session holds the ticket", (f) => f.working.length > 0)], (f) => ({ kind: "retry", why: `${f.note.ticket} could not be read to see whether this note is already on it: ${whyUnread(f.read)}` })),
  notes.branch("waiting", [notes.check("isWaitedOn", "no session holds the ticket", (f) => f.waiting.length > 0)], (f) => ({ kind: "hold", for: f.waiting })),
  notes.branch("unheld", [notes.guard("isRead", "the source could not read the ticket", (f): f is Facts & { read: { kind: "read" } } => f.read.kind === "read")], (f) => ({ kind: "comment", ticket: f.read.ticket })),
], notes.otherwise("unknown", (f) => ({ kind: "refuse", why: `${f.note.ticket} is not a ticket Backlog can read on ${f.source}: ${whyUnread(f.read)}` })))

const readOf = async (world: NoteWorld, ticket: string): Promise<Read> => {
  try { return { kind: "read", ticket: await world.read(ticket) } }
  catch (error) { return { kind: "unread", why: messageOf(error) } }
}

const factsOf = async (world: NoteWorld, id: string, note: TicketNote): Promise<Facts> => {
  const holders = (await world.holders(note.ticket)).filter((peer) => isOtherHolder(peer, note.from))
  const working = holders.filter(isWorking)
  const waiting = holders.filter((peer) => !isWorking(peer))
  const isOnlyWaitedOn = working.length === 0 && waiting.length > 0
  return { id, note, source: world.source, working, waiting, read: isOnlyWaitedOn ? UNASKED : await readOf(world, note.ticket) }
}

const run = async (world: NoteWorld, id: string, note: TicketNote, step: Step): Promise<NoteStanding> => {
  switch (step.kind) {
    case "answer": return { kind: "answered", answer: { result: step.noted } }
    case "refuse": return { kind: "answered", answer: { refusal: step.why } }
    case "hold": return { kind: "held", for: step.for.map((holder) => holder.callsign) }
    case "retry": return { kind: "pending", why: step.why }
    case "mail":
      for (const holder of step.to) await world.mail(holder, mailOf(note), id)
      return { kind: "answered", answer: { result: { outcome: "mailed", to: step.to.map((holder) => holder.callsign) } } }
    case "comment":
      await world.comment(step.ticket.id, commentOf(id, note, await world.projectOf(note.from)))
      return { kind: "answered", answer: { result: { outcome: "commented", ticket: note.ticket } } }
  }
}

const standingOf = async (world: NoteWorld, request: Pick<StationRequest, "id" | "input">): Promise<NoteStanding> => {
  const note = decodeTicketNote(request.input)
  if (note === null) return { kind: "answered", answer: { refusal: "A ticket-note carries the ticket, who it is from, and the note." } }
  try { return await run(world, request.id, note, notes.show(NOTE, await factsOf(world, request.id, note)).value) }
  catch (error) { return { kind: "pending", why: messageOf(error) } }
}

const isSelfOpened = (request: StationRequest, me: string) => request.from.kind === "station" && request.from.stationId === me

export const noteOnce = async (pass: RequestPass, request: StationRequest, world: NoteWorld): Promise<NoteStanding> => {
  const standing = await standingOf(world, request)
  if (standing.kind !== "answered") return standing
  await settleOnce(pass.tend.requests, request.id, standing.answer)
  if (isSelfOpened(request, pass.ctx.id)) await pass.tend.requests.forget({ id: request.id })
  return standing
}

export const forgetAnsweredNotes = async (pass: RequestPass): Promise<void> => {
  for (const request of pass.ctx.asked.filter((asked) => asked.kind === TICKET_NOTE && asked.outcome.state !== "pending" && isSelfOpened(asked, pass.ctx.id))) {
    await pass.tend.requests.forget({ id: request.id })
  }
}
