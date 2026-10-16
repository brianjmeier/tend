import { createHash } from "node:crypto"

import type { MessageAuthor, SessionPeer, StationRequest } from "tend"

import { isRecord, isString } from "./lib/decode"
import { messageOf } from "./lib/errors"
import { settleOnce, type Answer, type RequestPass } from "./lib/request-pass"
import { engineFor } from "./lib/rules-engine/table"
import type { NoteHearings } from "./note-hearings"
import { TicketNotFound, type Ticket } from "./sources/contract"

export const TICKET_NOTE = "ticket-note"

/** The session a note came from, when the request says. */
export type NoteSender = { kind: "session"; sessionId: string } | { kind: "unknown" }

export type TicketNote = { ticket: string; from: string; body: string; sender: NoteSender }

export type Noted = { outcome: "mailed"; to: readonly string[] } | { outcome: "commented"; ticket: string }

export type NoteStanding =
  | { kind: "answered"; answer: Answer<Noted> }
  | { kind: "held"; for: readonly string[]; awaiting: readonly string[] }
  | { kind: "sent"; to: readonly string[]; for: readonly string[]; awaiting: readonly string[] }
  | { kind: "pending"; why: string }

export type Hearing = "absent" | "unspoken" | "spoken"

/** A steer sent into a holder's running turn: taken, refused because the
 *  turn ended, or refused because the holder's program cannot be steered. */
export type Mailing = "sent" | "refused" | "unsteerable"

export type NoteWorld = {
  source: string
  holders: (ticket: string) => Promise<readonly SessionPeer[]>
  /** The callsign of the session `sessionId`, as the sessions Backlog reaches name it. */
  callsignOf: (sessionId: string) => Promise<string | null>
  projectOf: (callsign: string) => Promise<string | null>
  read: (ticket: string) => Promise<Ticket>
  comment: (ticket: string, text: string) => Promise<string>
  mail: (to: SessionPeer, body: string, requestId: string) => Promise<Mailing>
  hearing: (holder: SessionPeer, requestId: string) => Promise<Hearing>
  hearings: NoteHearings
  senderStands: (sessionId: string) => Promise<boolean>
  withdraw: (from: SessionPeer, requestId: string) => Promise<void>
  tell: (sessionId: string, body: string, requestId: string) => Promise<void>
}

const isWords = (value: unknown): value is string => isString(value) && value.trim() !== ""

export const ticketKeyOf = (ticket: string): string => ticket.trim().toUpperCase()

const SHAPELESS = "A ticket-note carries the ticket, who it is from, and the note."
const UNNAMED = "Backlog cannot name the session that opened this note; leave it with Backlog's ticketNote action, which names you."
const PERSON = "A ticket note is an agent's word; comment on the ticket yourself."

/** Who a note is from, by the request's verified author: Backlog's own
 *  action names the caller it verified; another station is itself; an
 *  agent is named by its session. */
type Opener = { kind: "named"; from: string; sender: NoteSender } | { kind: "agent"; sessionId: string } | { kind: "refused"; why: string }

const openerOf = (input: Record<string, unknown>, author: MessageAuthor, me: string): Opener => {
  switch (author.kind) {
    case "agent": return { kind: "agent", sessionId: author.sessionId }
    case "user": return { kind: "refused", why: PERSON }
    case "station": {
      if (author.stationId !== me) return { kind: "named", from: author.stationId, sender: { kind: "unknown" } }
      if (!isWords(input.from)) return { kind: "refused", why: SHAPELESS }
      return { kind: "named", from: input.from, sender: isWords(input.session) ? { kind: "session", sessionId: input.session } : { kind: "unknown" } }
    }
  }
}

type Asked = { kind: "note"; note: TicketNote } | { kind: "refused"; why: string }

const noteOf = async (world: NoteWorld, request: Pick<StationRequest, "input" | "from">, me: string): Promise<Asked> => {
  const { input } = request
  if (!isRecord(input) || !isWords(input.ticket) || !isWords(input.body)) return { kind: "refused", why: SHAPELESS }
  const opener = openerOf(input, request.from, me)
  const asked = { ticket: ticketKeyOf(input.ticket), body: input.body }
  if (opener.kind === "refused") return opener
  if (opener.kind === "named") return { kind: "note", note: { ...asked, from: opener.from, sender: opener.sender } }
  const callsign = await world.callsignOf(opener.sessionId)
  return callsign === null ? { kind: "refused", why: UNNAMED } : { kind: "note", note: { ...asked, from: callsign, sender: { kind: "session", sessionId: opener.sessionId } } }
}

export const noteIdOf = (sessionId: string, note: Pick<TicketNote, "ticket" | "body">): string =>
  `note-${createHash("sha256").update(JSON.stringify([sessionId, note.ticket, note.body])).digest("hex").slice(0, 32)}`

const markerOf = (id: string) => `<!-- tend-backlog-note:${id} -->`

/** Who a comment is signed by: the sender with its project, or Tend alone
 *  once the sender is deleted and its callsign names no one. */
type Signer = { kind: "sender"; from: string; project: string | null } | { kind: "tend" }

const signatureOf = (signer: Signer): string => {
  if (signer.kind === "tend") return "— through Tend"
  return signer.project === null ? `— ${signer.from}, through Tend` : `— ${signer.from}, on ${signer.project}, through Tend`
}

const commentOf = (id: string, note: TicketNote, signer: Signer) => [note.body, "", signatureOf(signer), "", markerOf(id)].join("\n")

const mailOf = (note: TicketNote) => `${note.from} left a note on ${note.ticket}, which you hold:\n\n${note.body}`

type Read = { kind: "read"; ticket: Ticket } | { kind: "missing"; why: string } | { kind: "unread"; why: string } | { kind: "unasked" }

type Holder = { peer: SessionPeer; hearing: Hearing }

type Holders = { live: readonly Holder[]; gone: readonly Holder[] }

type SenderState = "stands" | "gone" | "unknown"

/** Whom Backlog tells that a note became a comment: the sender while it
 *  stands, or nobody. */
type Telling = { kind: "sender"; sessionId: string } | { kind: "nobody" }

const tellingOf = (sender: NoteSender, state: SenderState): Telling =>
  sender.kind === "session" && state === "stands" ? { kind: "sender", sessionId: sender.sessionId } : { kind: "nobody" }

const toldOf = (note: TicketNote) => `Your note became a comment on ${note.ticket} in Linear: no session holding the ticket heard it, so whoever Brian starts on it will read it there.`

const tell = async (world: NoteWorld, telling: Telling, note: TicketNote, id: string): Promise<void> => {
  if (telling.kind === "sender") await world.tell(telling.sessionId, toldOf(note), `${id}-commented`)
}

type Facts = Holders & { id: string; note: TicketNote; source: string; read: Read }

type Step =
  | { kind: "answer"; noted: Noted }
  | { kind: "mail"; to: readonly SessionPeer[]; unheard: readonly SessionPeer[]; absent: readonly SessionPeer[] }
  | { kind: "retry"; why: string }
  | { kind: "hold"; for: readonly SessionPeer[]; absent: readonly SessionPeer[] }
  | { kind: "comment"; ticket: Ticket }
  | { kind: "refuse"; why: string }

const isOtherHolder = (peer: SessionPeer, from: string): boolean => peer.glance !== null && peer.callsign !== from

const isWorking = (peer: SessionPeer): boolean => peer.glance?.status === "running"

const isSpoken = (holder: Holder): boolean => holder.hearing === "spoken"

const toMailOf = (f: Holders): SessionPeer[] => f.live.filter((holder) => holder.hearing === "absent" && isWorking(holder.peer)).map((holder) => holder.peer)

const absentOf = (f: Holders): SessionPeer[] => f.live.filter((holder) => holder.hearing === "absent").map((holder) => holder.peer)

const unheardOf = (f: Holders): SessionPeer[] => f.live.filter((holder) => !isSpoken(holder)).map((holder) => holder.peer)

const heardByOf = (f: Holders): string[] => [...f.live, ...f.gone].filter(isSpoken).map((holder) => holder.peer.callsign)

const isNoted = (f: Facts): boolean => f.read.kind === "read" && (f.read.ticket.comments ?? []).some((comment) => comment.body.includes(markerOf(f.id)))

const whyOf = (read: Read): string => ("why" in read ? read.why : "")

const isChecked = (f: Facts): boolean => f.read.kind === "read" || f.read.kind === "missing"

const UNASKED: Read = { kind: "unasked" }

const notes = engineFor<Facts>()

const NOTE = notes.table<Step>([
  notes.branch("noted", [notes.check("isNoted", "no comment on the ticket carries this note", isNoted)], (f) => ({ kind: "answer", noted: { outcome: "commented", ticket: f.note.ticket } })),
  notes.branch("heard", [notes.check("isHeld", "no session holds the ticket", (f) => f.live.length > 0), notes.check("isHeardByAll", "a holder has not been handed the note yet", (f) => f.live.every(isSpoken))], (f) => ({ kind: "answer", noted: { outcome: "mailed", to: heardByOf(f) } })),
  notes.branch("worked", [notes.check("isWorked", "no working session holds the ticket without the note", (f) => toMailOf(f).length > 0), notes.check("isChecked", "the ticket could not be read for this note's comment", isChecked)], (f) => ({ kind: "mail", to: toMailOf(f), unheard: unheardOf(f), absent: absentOf(f) })),
  notes.branch("unchecked", [notes.check("isWorked", "no working session holds the ticket without the note", (f) => toMailOf(f).length > 0)], (f) => ({ kind: "retry", why: `${f.note.ticket} could not be read to see whether this note is already on it: ${whyOf(f.read)}` })),
  notes.branch("waiting", [notes.check("isWaitedOn", "no session holds the ticket", (f) => f.live.length > 0)], (f) => ({ kind: "hold", for: unheardOf(f), absent: absentOf(f) })),
  notes.branch("heardBeforeLeaving", [notes.check("isHeardByOne", "no holder that left was handed the note", (f) => heardByOf(f).length > 0)], (f) => ({ kind: "answer", noted: { outcome: "mailed", to: heardByOf(f) } })),
  notes.branch("unheld", [notes.guard("isRead", "the source could not read the ticket", (f): f is Facts & { read: { kind: "read" } } => f.read.kind === "read")], (f) => ({ kind: "comment", ticket: f.read.ticket })),
  notes.branch("unreadable", [notes.check("isUnread", "the source answered whether the ticket exists", (f) => f.read.kind === "unread")], (f) => ({ kind: "retry", why: `${f.note.ticket} could not be read on ${f.source}: ${whyOf(f.read)}` })),
], notes.otherwise("missing", (f) => ({ kind: "refuse", why: `${f.note.ticket} is not a ticket on ${f.source}, and nobody holds it, so the note has nowhere to go: ${whyOf(f.read)}` })))

const readOf = async (world: NoteWorld, ticket: string): Promise<Read> => {
  try { return { kind: "read", ticket: await world.read(ticket) } }
  catch (error) { return { kind: error instanceof TicketNotFound ? "missing" : "unread", why: messageOf(error) } }
}

const mailboxHearingOf = (read: Hearing, wasSent: boolean): Hearing => (read === "absent" && wasSent ? "spoken" : read)

const hearingOf = async (world: NoteWorld, id: string, peer: SessionPeer): Promise<Hearing> => {
  const recorded = await world.hearings.of(id)
  if (recorded.heard.has(peer.id)) return "spoken"
  const hearing = mailboxHearingOf(await world.hearing(peer, id), recorded.sent.has(peer.id))
  if (hearing === "spoken") await world.hearings.heard(id, peer.id)
  return hearing
}

/** Holders whose program cannot be steered: a note is never handed them
 *  without a turn of their own, so it counts them as holding nothing. */
type Unreachable = ReadonlySet<string>

const holdersOf = async (world: NoteWorld, id: string, note: TicketNote, unreachable: Unreachable): Promise<Holders> => {
  const holders: Holder[] = []
  for (const peer of (await world.holders(note.ticket)).filter((each) => isOtherHolder(each, note.from) && !unreachable.has(each.id))) holders.push({ peer, hearing: await hearingOf(world, id, peer) })
  return { live: holders.filter((holder) => !holder.peer.archived), gone: holders.filter((holder) => holder.peer.archived) }
}

const isReadNeeded = (seen: Holders): boolean =>
  toMailOf(seen).length > 0 || (seen.live.length === 0 && heardByOf(seen).length === 0)

const senderStateOf = async (world: NoteWorld, sender: NoteSender): Promise<SenderState> => {
  if (sender.kind === "unknown") return "unknown"
  return (await world.senderStands(sender.sessionId)) ? "stands" : "gone"
}

const factsOf = async (world: NoteWorld, id: string, note: TicketNote, unreachable: Unreachable): Promise<Facts> => {
  const seen = await holdersOf(world, id, note, unreachable)
  if (!isReadNeeded(seen)) return { id, note, source: world.source, ...seen, read: UNASKED }
  const read = await readOf(world, note.ticket)
  return { id, note, source: world.source, ...(await holdersOf(world, id, note, unreachable)), read }
}

const signerOf = async (world: NoteWorld, note: TicketNote, sender: SenderState): Promise<Signer> =>
  sender === "gone" ? { kind: "tend" } : { kind: "sender", from: note.from, project: await world.projectOf(note.from) }

type Mailed = { standing: NoteStanding; unsteerable: readonly string[] }

const mailedOf = async (world: NoteWorld, id: string, note: TicketNote, step: Extract<Step, { kind: "mail" }>): Promise<Mailed> => {
  const { to, unheard, absent } = step
  const sent: string[] = []
  const unsteerable: string[] = []
  for (const holder of to) {
    const mailing = await world.mail(holder, mailOf(note), id)
    if (mailing === "sent") {
      await world.hearings.sent(id, holder.id)
      sent.push(holder.callsign)
    }
    if (mailing === "unsteerable") unsteerable.push(holder.id)
  }
  const waitsOn = (holder: SessionPeer) => !sent.includes(holder.callsign) && !unsteerable.includes(holder.id)
  const waiting = unheard.filter(waitsOn).map((holder) => holder.callsign)
  const awaiting = absent.filter(waitsOn).map((holder) => holder.id)
  return { standing: sent.length > 0 ? { kind: "sent", to: sent, for: waiting, awaiting } : { kind: "held", for: waiting, awaiting }, unsteerable }
}

/** The note's standing once the holders it can reach are known: when the
 *  only holders it was mailed to cannot be steered, it is weighed again
 *  without them, so it never waits on a holder that can never take it. */
const settleNote = async (world: NoteWorld, id: string, note: TicketNote, unreachable: Unreachable): Promise<NoteStanding> => {
  const facts = await factsOf(world, id, note, unreachable)
  const step = notes.show(NOTE, facts).value
  if (step.kind !== "mail") return run(world, facts, step)
  const mailed = await mailedOf(world, id, note, step)
  if (mailed.standing.kind === "sent" || mailed.unsteerable.length === 0) return mailed.standing
  return settleNote(world, id, note, new Set([...unreachable, ...mailed.unsteerable]))
}

const run = async (world: NoteWorld, f: Facts, step: Exclude<Step, { kind: "mail" }>): Promise<NoteStanding> => {
  const { id, note } = f
  switch (step.kind) {
    case "answer": return { kind: "answered", answer: { result: step.noted } }
    case "refuse": return { kind: "answered", answer: { refusal: step.why } }
    case "hold": return { kind: "held", for: step.for.map((holder) => holder.callsign), awaiting: step.absent.map((holder) => holder.id) }
    case "retry": return { kind: "pending", why: step.why }
    case "comment": {
      for (const holder of f.gone.filter((gone) => gone.hearing === "unspoken")) {
        await world.withdraw(holder.peer, id)
        await world.hearings.withdrawn(id, holder.peer.id)
      }
      const sender = await senderStateOf(world, note.sender)
      await world.comment(step.ticket.id, commentOf(id, note, await signerOf(world, note, sender)))
      await tell(world, tellingOf(note.sender, sender), note, id)
      return { kind: "answered", answer: { result: { outcome: "commented", ticket: note.ticket } } }
    }
  }
}

const standingOf = async (world: NoteWorld, request: Pick<StationRequest, "id" | "input" | "from">, me: string): Promise<NoteStanding> => {
  try {
    const asked = await noteOf(world, request, me)
    if (asked.kind === "refused") return { kind: "answered", answer: { refusal: asked.why } }
    return await settleNote(world, request.id, asked.note, new Set())
  }
  catch (error) { return { kind: "pending", why: messageOf(error) } }
}

const isSelfOpened = (request: StationRequest, me: string) => request.from.kind === "station" && request.from.stationId === me

const noteOnce = async (pass: RequestPass, request: StationRequest, world: NoteWorld): Promise<NoteStanding> => {
  const standing = await standingOf(world, request, pass.ctx.id)
  if (standing.kind !== "answered") return standing
  await settleOnce(pass.tend.requests, request.id, standing.answer)
  if (isSelfOpened(request, pass.ctx.id)) await pass.tend.requests.forget({ id: request.id })
  return standing
}

const answeredOf = (outcome: Exclude<StationRequest["outcome"], { state: "pending" }>): NoteStanding =>
  ({ kind: "answered", answer: outcome.state === "settled" ? { result: outcome.result as Noted } : { refusal: outcome.refusal } })

/** Takes up one note at a time per request: a call and a pass that reach the
 *  same note share the one standing. `null` is a request no longer there. */
export const createNoteTaker = () => {
  const atWork = new Map<string, Promise<NoteStanding | null>>()
  const take = async (pass: RequestPass, id: string, world: NoteWorld): Promise<NoteStanding | null> => {
    const [request] = (await pass.tend.requests.list({ id })).requests
    if (request === undefined) return null
    return request.outcome.state === "pending" ? noteOnce(pass, request, world) : answeredOf(request.outcome)
  }
  return {
    isAtWork: (id: string): boolean => atWork.has(id),
    atWork: (): readonly string[] => [...atWork.keys()],
    now: (pass: RequestPass, id: string, world: NoteWorld): Promise<NoteStanding | null> => {
      const standing = atWork.get(id) ?? take(pass, id, world).finally(() => atWork.delete(id))
      atWork.set(id, standing)
      return standing
    },
  }
}

export const forgetAnsweredNotes = async (pass: RequestPass): Promise<void> => {
  for (const request of pass.ctx.asked.filter((asked) => asked.kind === TICKET_NOTE && asked.outcome.state !== "pending" && isSelfOpened(asked, pass.ctx.id))) {
    await pass.tend.requests.forget({ id: request.id })
  }
}
