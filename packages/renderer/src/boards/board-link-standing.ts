import type { BoardRecord, BoardTarget } from "../../../boards/src/board-geometry"
import type { TendBoardStation } from "../../../protocol/src/client"
import { holderOfTarget, type BoardHolder, type BoardRef } from "../../../boards/src/board-holder"

export type StaleWord = "Archived" | "Closed" | "Gone"

export type LinkStanding =
  | { readonly kind: "live"; readonly board: string; readonly holder: string; readonly shape: string | null }
  | { readonly kind: "stale"; readonly word: StaleWord | null }

export type LinkHistory = {
  readonly archivedSessions: ReadonlySet<string> | undefined
  readonly closedBoards: ReadonlyMap<string, ReadonlySet<string>>
}

export type HeldBoards = { readonly name: string; readonly boards: Readonly<Record<string, BoardRecord>> }

export type BoardsHeld = (holder: BoardHolder) => HeldBoards | undefined

export const sessionNameOf = (session: { readonly displayName: string; readonly id: string }): string =>
  session.displayName.length > 0 ? session.displayName : session.id

export const heldIn = (stations: readonly TendBoardStation[]): BoardsHeld => {
  const byStation = new Map<string, HeldBoards>()
  const bySession = new Map<string, HeldBoards>()
  for (const station of stations) {
    if (!byStation.has(station.id)) byStation.set(station.id, { name: station.title, boards: station.boards ?? {} })
    for (const session of station.sessions) {
      if (session.conversation !== undefined && !bySession.has(session.id)) {
        bySession.set(session.id, { name: sessionNameOf(session), boards: session.conversation.boards ?? {} })
      }
    }
  }
  return (holder) => ("session" in holder ? bySession.get(holder.session) : byStation.get(holder.station))
}

const boardIn = (held: HeldBoards, id: string): BoardRecord | undefined =>
  Object.hasOwn(held.boards, id) ? held.boards[id] : undefined

export const boardAt = (stations: readonly TendBoardStation[]): ((ref: BoardRef) => BoardRecord | undefined) => {
  const heldBy = heldIn(stations)
  return (ref) => {
    const held = heldBy(ref.holder)
    return held === undefined ? undefined : boardIn(held, ref.board)
  }
}

const firstWords = (shape: BoardRecord["shapes"][number]): string =>
  "text" in shape && typeof shape.text === "string" && shape.text.trim().length > 0 ? shape.text.trim().split("\n")[0]! : shape.id

export const linkStandingOf = (to: BoardTarget, heldBy: BoardsHeld, history: LinkHistory): LinkStanding => {
  const held = heldBy(holderOfTarget(to))
  const board = held === undefined ? undefined : boardIn(held, to.board)
  if (held !== undefined && board !== undefined) {
    if (to.shape === undefined) return { kind: "live", board: board.name ?? to.board, holder: held.name, shape: null }
    const shape = board.shapes.find((candidate) => candidate.id === to.shape)
    if (shape !== undefined) return { kind: "live", board: board.name ?? to.board, holder: held.name, shape: firstWords(shape) }
    return { kind: "stale", word: "Gone" }
  }
  if (to.session === undefined) return { kind: "stale", word: "Gone" }
  if (held !== undefined) {
    const closed = history.closedBoards.get(to.session)
    if (closed === undefined) return { kind: "stale", word: null }
    return { kind: "stale", word: closed.has(to.board) ? "Closed" : "Gone" }
  }
  if (history.archivedSessions === undefined) return { kind: "stale", word: null }
  return { kind: "stale", word: history.archivedSessions.has(to.session) ? "Archived" : "Gone" }
}

export type LinkHistoryNeeds = {
  readonly sessions: readonly string[]
  readonly boards: Readonly<Record<string, readonly string[]>>
}

export const linkHistoryNeeds = (targets: readonly BoardTarget[], heldBy: BoardsHeld): LinkHistoryNeeds => {
  const sessions = new Set<string>()
  const boards = new Map<string, Set<string>>()
  for (const to of targets.flatMap((target) => (target.session === undefined ? [] : [{ session: target.session, board: target.board }]))) {
    const held = heldBy(to)
    if (held === undefined) sessions.add(to.session)
    else if (boardIn(held, to.board) === undefined) boards.set(to.session, (boards.get(to.session) ?? new Set()).add(to.board))
  }
  return {
    sessions: [...sessions].sort(),
    boards: Object.fromEntries([...boards.keys()].sort().map((session) => [session, [...boards.get(session)!].sort()])),
  }
}

export const staleRefusal = (word: StaleWord | null): string => {
  switch (word) {
    case "Archived":
      return "The board this link goes to is on an archived conversation; restore it to follow the link."
    case "Closed":
      return "The board this link goes to is closed; restore it to follow the link."
    case "Gone":
      return "The board this link goes to is gone."
    case null:
      return "The board this link goes to is not open."
  }
}
