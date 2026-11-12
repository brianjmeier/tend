import { STARTER_BOARDS, type StarterBoardName } from "../../../../packages/protocol/src/garden-starter-boards"
import { editTemplate, PROPOSALS_PER_BOARD, type SourceCatalogue, type Template } from "../../../../packages/protocol/src/garden-template"
import { speakably } from "../../../../packages/protocol/src/errors"
import { cloneGardenBoard, lockedBoard, type GardenBoard, type Proposal, type Proposer } from "../../../../packages/protocol/src/garden-board"
import { decodeHomeTendy, growsFrom, HOME_GARDEN_ID, HOME_MACHINE, placementRefusal, type HomeTendy, type Placement, type Placer, type Tree } from "../../../../packages/protocol/src/garden-tree"
import type {
  GardenBoardDropInput,
  GardenBoardInput,
  GardenBoardProposeInput,
  GardenHomeSetInput,
  SessionAdoptInput,
} from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Clock } from "../runtime/timers"
import type { SessionRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { isPerson, type Caller } from "../transport/caller"

export const GARDENS_SHUTDOWN_MESSAGE = "The Tend daemon is stopping; no garden was changed."

export const HOME_ELSEWHERE_MESSAGE = "Home's board and Home's Tendy live on the machine Tend is read from."

type GardenRole = { readonly starterBoard: StarterBoardName; readonly childRoles: readonly string[] }

const roleOf = (document: Pick<StateDocument, "stations">, stationId: string): GardenRole => {
  const station = document.stations.find((candidate) => candidate.id === stationId)
  return { starterBoard: station?.starterBoard ?? "blank", childRoles: station?.childRoles ?? [] }
}

export const starterBoardOf = (document: Pick<StateDocument, "stations">, stationId: string): GardenBoard =>
  lockedBoard(structuredClone(STARTER_BOARDS[roleOf(document, stationId).starterBoard]))

export type GardenBoards = {
  read(input: GardenBoardInput): GardenBoard
  propose(input: GardenBoardProposeInput, caller: Caller): Promise<{ id: string }>
  drop(input: GardenBoardDropInput, caller: Caller): Promise<void>
  discard(input: GardenBoardInput, caller: Caller): Promise<void>
  lock(input: GardenBoardInput, caller: Caller): Promise<void>
}

export type Gardens = {
  adopt(input: SessionAdoptInput, caller: Caller): Promise<void>
  setHome(input: GardenHomeSetInput, caller: Caller): Promise<void>
  boards: GardenBoards
}

type Held = { readonly stationId: string; readonly session: SessionRecord }

const tendyIn = (document: Pick<StateDocument, "stations">, id: string): Held | undefined => {
  const station = document.stations.find((candidate) => candidate.sessions.some((session) => session.id === id))
  const session = station?.sessions.find((candidate) => candidate.id === id)
  return station === undefined || session === undefined ? undefined : { stationId: station.id, session }
}

const withTendy = (document: StateDocument, id: string, update: (session: SessionRecord) => SessionRecord): StateDocument => ({
  ...document,
  stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => (session.id === id ? update(session) : session)) })),
})

const requireTendy = (document: Pick<StateDocument, "stations">, id: string): Held =>
  tendyIn(document, id) ?? speakably(`There is no Tendy "${id}".`)

const startedFrom = (document: Pick<StateDocument, "stations">, id: string, ancestor: string): boolean =>
  growsFrom((each) => tendyIn(document, each)?.session.parentId, id, ancestor)

const treeIn = (document: Pick<StateDocument, "stations" | "archived">): Tree => ({
  parentOf: (id) => tendyIn(document, id)?.session.parentId,
  holderOf: (id) => {
    const held = tendyIn(document, id)
    return held === undefined ? undefined : { role: held.stationId, offers: roleOf(document, held.stationId).childRoles }
  },
  archived: (id) => document.archived.some((entry) => entry.session.id === id),
})

export type TendyParent = { readonly id: string; readonly by: Placer }

export const requirePlaced = (document: Pick<StateDocument, "stations" | "archived">, by: Placer, placement: Placement): void => {
  const refusal = placementRefusal(treeIn(document), by, placement)
  if (refusal !== undefined) speakably(refusal)
}

export const withoutTendy = (document: StateDocument, removed: SessionRecord): StateDocument => ({
  ...document,
  homeGarden: document.homeGarden.tendy.kind === "tendy" && document.homeGarden.tendy.id === removed.id
    ? { ...document.homeGarden, tendy: { kind: "none" } }
    : document.homeGarden,
  stations: document.stations.map((station) => ({
    ...station,
    sessions: station.sessions.map((session) => (session.parentId === removed.id ? withParent(session, removed.parentId) : session)),
  })),
})

const withParent = (session: SessionRecord, parent: string | undefined): SessionRecord => {
  const { parentId: _parentId, ...rest } = session
  return parent === undefined ? rest : { ...rest, parentId: parent }
}

const placerOf = (caller: Caller): Placer => {
  if (isPerson(caller)) return { kind: "person" }
  if (caller.kind === "station") return { kind: "role", role: caller.stationId }
  return speakably("A Tendy is given a new parent by the person or a role.")
}

const adopted = (input: SessionAdoptInput, caller: Caller) => (document: StateDocument): StateDocument => {
  const held = tendyIn(document, input.id) ?? speakably(`The session "${input.id}" is not on the board.`)
  requirePlaced(document, placerOf(caller), { tendy: input.id, role: held.stationId, parent: input.parent })
  return withTendy(document, input.id, (session) => withParent(session, input.parent === HOME_GARDEN_ID ? undefined : input.parent))
}

const boardIn = (document: StateDocument, garden: string): GardenBoard =>
  garden === HOME_GARDEN_ID ? document.homeGarden.board : requireTendy(document, garden).session.board

const withBoard = (document: StateDocument, garden: string, board: GardenBoard): StateDocument =>
  garden === HOME_GARDEN_ID
    ? { ...document, homeGarden: { ...document.homeGarden, board } }
    : withTendy(document, garden, (session) => ({ ...session, board }))

type Pending = { readonly template: Template; readonly stale: readonly string[] }

const pendingOf = (board: GardenBoard, catalogue: SourceCatalogue): Pending =>
  board.proposals.reduce<Pending>((pending, proposal) => {
    const outcome = editTemplate(pending.template, proposal.edit, catalogue)
    if (outcome.kind === "edited") return { ...pending, template: outcome.template }
    return { ...pending, stale: [...pending.stale, `The proposal "${proposal.id}" no longer applies: ${outcome.reasons.join(" ")}`] }
  }, { template: board.template, stale: [] })

const isHomesTendy = (document: StateDocument, id: string): boolean =>
  document.homeGarden.tendy.kind === "tendy" && document.homeGarden.tendy.id === id

const requireTends = (document: StateDocument, tendy: string, garden: string): void => {
  if (isHomesTendy(document, tendy)) return
  if (garden !== HOME_GARDEN_ID && startedFrom(document, garden, tendy)) return
  speakably("A Tendy tends only its own garden and the gardens inside it.")
}

const requireHolds = (document: StateDocument, role: string, garden: string): void => {
  if (garden !== HOME_GARDEN_ID && tendyIn(document, garden)?.stationId === role) return
  speakably("A role tends only the gardens of the Tendies it holds.")
}

const proposerOf = (document: StateDocument, caller: Caller, garden: string): Proposer => {
  if (isPerson(caller)) return { kind: "person" }
  if (caller.kind === "agent") {
    requireTends(document, caller.sessionId, garden)
    return { kind: "tendy", sessionId: caller.sessionId }
  }
  if (caller.kind !== "station") return speakably("A board change is proposed by the person, a Tendy or a role.")
  requireHolds(document, caller.stationId, garden)
  return { kind: "role", role: caller.stationId }
}

const proposed = (input: GardenBoardProposeInput, caller: Caller, catalogue: SourceCatalogue, made: { readonly id: string; readonly at: string }) =>
  (document: StateDocument): StateDocument => {
    const board = boardIn(document, input.garden)
    const by = proposerOf(document, caller, input.garden)
    if (board.proposals.length >= PROPOSALS_PER_BOARD) speakably(`The board already holds ${PROPOSALS_PER_BOARD} waiting proposals, the most it takes. Drop or lock some first.`)
    const outcome = editTemplate(pendingOf(board, catalogue).template, input.edit, catalogue)
    if (outcome.kind === "refused") speakably(`The proposal does not apply: ${outcome.reasons.join(" ")}`)
    const proposal: Proposal = { id: made.id, edit: outcome.edit, by, at: made.at }
    return withBoard(document, input.garden, { ...board, proposals: [...board.proposals, proposal] })
  }

const madeBy = (caller: Caller, proposal: Proposal): boolean => {
  if (isPerson(caller)) return true
  if (caller.kind === "agent") return proposal.by.kind === "tendy" && proposal.by.sessionId === caller.sessionId
  return caller.kind === "station" && proposal.by.kind === "role" && proposal.by.role === caller.stationId
}

const dropped = (input: GardenBoardDropInput, caller: Caller) => (document: StateDocument): StateDocument => {
  const board = boardIn(document, input.garden)
  const proposal = board.proposals.find((candidate) => candidate.id === input.proposal)
  if (proposal === undefined) {
    const known = board.proposals.length === 0 ? "The board holds no proposals." : `The proposals are: ${board.proposals.map((each) => each.id).join(", ")}.`
    speakably(`There is no proposal "${input.proposal}". ${known}`)
  }
  if (!madeBy(caller, proposal)) speakably("A proposal is dropped by the person or whoever made it.")
  return withBoard(document, input.garden, { ...board, proposals: board.proposals.filter((candidate) => candidate.id !== input.proposal) })
}

const discarded = (input: GardenBoardInput) => (document: StateDocument): StateDocument =>
  withBoard(document, input.garden, lockedBoard(boardIn(document, input.garden).template))

const locked = (input: GardenBoardInput, catalogue: SourceCatalogue) => (document: StateDocument): StateDocument => {
  const pending = pendingOf(boardIn(document, input.garden), catalogue)
  if (pending.stale.length > 0) speakably(`${pending.stale.join(" ")} Drop it, then lock.`)
  return withBoard(document, input.garden, lockedBoard(pending.template))
}

const homeSet = (tendy: HomeTendy, elsewhere: (id: string) => boolean) => (document: StateDocument): StateDocument => {
  if (tendy.kind === "tendy" && tendyIn(document, tendy.id) === undefined && !elsewhere(tendy.id)) speakably(`There is no Tendy "${tendy.id}".`)
  return { ...document, homeGarden: { ...document.homeGarden, tendy } }
}

const requireHomeTendy = (value: unknown): HomeTendy =>
  decodeHomeTendy(value, "tendy", (detail) => speakably(`Home's Tendy is { kind: "tendy", id } or { kind: "none" }: ${detail}.`))

const requirePress = (caller: Caller, what: string): void => {
  if (!isPerson(caller)) speakably(`Only the person ${what}.`)
}

export const createGardens = (options: {
  readonly scope: DaemonScope
  readonly writer: StateWriter
  readonly clock: Pick<Clock, "now">
  readonly mintId: () => string
  readonly machineId: string
  readonly sources: () => SourceCatalogue
  readonly elsewhere: (id: string) => boolean
}): Gardens => {
  const { scope, writer, clock } = options
  const requireBoardHere = (garden: string): void => {
    if (garden === HOME_GARDEN_ID && options.machineId !== HOME_MACHINE) speakably(HOME_ELSEWHERE_MESSAGE)
  }
  const commit = async (update: (document: StateDocument) => StateDocument): Promise<void> => {
    if (!scope.accepting) speakably(GARDENS_SHUTDOWN_MESSAGE)
    await writer.write((document) => {
      if (!scope.accepting) speakably(GARDENS_SHUTDOWN_MESSAGE)
      return update(document)
    })
  }
  const stamp = (): string => new Date(clock.now()).toISOString()
  return {
    adopt: async (input, caller) => {
      await commit(adopted(input, caller))
    },
    setHome: async (input, caller) => {
      requirePress(caller, "chooses Home's Tendy")
      requireBoardHere(HOME_GARDEN_ID)
      await commit(homeSet(requireHomeTendy(input.tendy), options.elsewhere))
    },
    boards: {
      read: (input) => {
        requireBoardHere(input.garden)
        return cloneGardenBoard(boardIn(writer.current(), input.garden))
      },
      propose: async (input, caller) => {
        requireBoardHere(input.garden)
        const id = `proposal-${options.mintId()}`
        await commit(proposed(input, caller, options.sources(), { id, at: stamp() }))
        return { id }
      },
      drop: async (input, caller) => {
        requireBoardHere(input.garden)
        await commit(dropped(input, caller))
      },
      discard: async (input, caller) => {
        requirePress(caller, "discards a board's proposals")
        requireBoardHere(input.garden)
        await commit(discarded(input))
      },
      lock: async (input, caller) => {
        requirePress(caller, "locks a board")
        requireBoardHere(input.garden)
        await commit(locked(input, options.sources()))
      },
    },
  }
}
