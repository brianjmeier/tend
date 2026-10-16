import type { TicketGlance, TicketSource, TicketStanding } from "./sources/contract"

/** How a desk read takes a project's tickets: as the station last read
 *  them, while that read is fresh, or from the source now. */
export type TicketRead = "cached" | "fresh"

export const TICKET_READS: readonly TicketRead[] = ["cached", "fresh"]

export type DeskTickets = {
  readonly read: (source: TicketSource, project: string, standing: TicketStanding, how: TicketRead) => Promise<readonly TicketGlance[]>
  readonly forget: () => void
}

/** One cache of every open desk's tickets: a project's read is shared while
 *  it is younger than `freshMs`, a fresh read replaces it, and `forget`
 *  drops them all. A read that fails is never held. */
export const deskTickets = (now: () => number, freshMs: number): DeskTickets => {
  const held = new Map<string, { readonly at: number; readonly read: Promise<readonly TicketGlance[]> }>()
  return {
    read: (source, project, standing, how) => {
      const key = `${standing}:${project}`
      const standingRead = held.get(key)
      if (how === "cached" && standingRead !== undefined && now() - standingRead.at < freshMs) return standingRead.read
      const read = source.projectTickets(project, standing)
      held.set(key, { at: now(), read })
      read.catch(() => { if (held.get(key)?.read === read) held.delete(key) })
      return read
    },
    forget: () => { held.clear() },
  }
}

/** `source` whose ticket writes drop every desk's held tickets once they
 *  land or fail, so the next desk read shows what Backlog changed. */
export const forgettingDeskTickets = (source: TicketSource, tickets: Pick<DeskTickets, "forget">): TicketSource => ({
  ...source,
  create: (draft) => source.create(draft).finally(tickets.forget),
  update: (id, patch) => source.update(id, patch).finally(tickets.forget),
})
