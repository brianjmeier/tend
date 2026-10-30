import { decodeFiledAs, type FiledAs } from "./lib/item-shapes"
import { isRecord } from "./lib/decode"

export type FiledTicket = { ticket: string; filedAs: FiledAs }

/** How each ticket Backlog filed was asked for, kept until the ticket is finished. */
export type FiledAsTickets = {
  of: (ticket: string) => FiledAs | null
  keep: (ticket: string, filedAs: FiledAs) => Promise<void>
  tickets: () => readonly string[]
  remove: (tickets: readonly string[]) => Promise<void>
}

type FiledAsSave = (filed: readonly FiledTicket[]) => Promise<void>

const filedTicketOf = (value: unknown): FiledTicket[] => {
  if (!isRecord(value) || typeof value.ticket !== "string" || value.ticket === "") return []
  const filedAs = decodeFiledAs(value.filedAs)
  return filedAs === null ? [] : [{ ticket: value.ticket, filedAs }]
}

export const decodeFiledTickets = (value: unknown): FiledTicket[] => (Array.isArray(value) ? value.flatMap(filedTicketOf) : [])

export const filedAsTicketsOf = (initial: readonly FiledTicket[], save: FiledAsSave): FiledAsTickets => {
  const held = new Map(initial.map((filed) => [filed.ticket, filed.filedAs]))
  const saved = () => save([...held].map(([ticket, filedAs]) => ({ ticket, filedAs })))
  return {
    of: (ticket) => held.get(ticket) ?? null,
    keep: async (ticket, filedAs) => {
      held.set(ticket, filedAs)
      await saved()
    },
    tickets: () => [...held.keys()],
    remove: async (tickets) => {
      const removed = tickets.filter((ticket) => held.delete(ticket))
      if (removed.length === 0) return
      await saved()
    },
  }
}
