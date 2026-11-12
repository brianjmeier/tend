import { starterBoard, type StarterBoardName } from "../../../../packages/protocol/src/garden-starter-boards"
import type { SourceCatalogue } from "../../../../packages/protocol/src/garden-template"
import { speakably } from "../../../../packages/protocol/src/errors"
import { cloneGardenBoard, discarded, locked, withoutProposal, withProposal, type Changed, type GardenBoard, type Proposer } from "../../../../packages/protocol/src/garden-board"
import { decodeHomeTendy, HOME_GARDEN_ID, type HomeTendy } from "../../../../packages/protocol/src/garden-home"
import { growsFrom, holds, placementRefusal, treeOf, type Placement, type Placer, type Tree } from "../../../../packages/protocol/src/garden-tree"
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
import { tendiesIn, tendyIn, withTendy, withTendyAdded, type Held } from "../state/tendies"
import { isPerson, type Caller } from "../transport/caller"

export const GARDENS_SHUTDOWN_MESSAGE = "The Tend daemon is stopping; no garden was changed."

export const HOME_ELSEWHERE_MESSAGE = "Home's board and Home's Tendy live on the machine Tend is read from."

type GardenRole = { readonly starterBoard: StarterBoardName; readonly childRoles: readonly string[] }

const roleOf = (document: Pick<StateDocument, "stations">, stationId: string): GardenRole => {
  const station = document.stations.find((candidate) => candidate.id === stationId)
  return { starterBoard: station?.starterBoard ?? "blank", childRoles: station?.childRoles ?? [] }
}

const starterBoardOf = (document: Pick<StateDocument, "stations">, stationId: string): GardenBoard =>
  starterBoard(roleOf(document, stationId).starterBoard)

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

const requireTendy = (document: Pick<StateDocument, "stations" | "tendies">, id: string): Held =>
  tendyIn(document, id) ?? speakably(`There is no Tendy "${id}".`)

const treeIn = (document: Pick<StateDocument, "stations" | "tendies" | "archived">): Tree =>
  treeOf(
    tendiesIn(document).map(({ stationId, session }) => ({ id: session.id, parentId: session.parentId, role: stationId, offers: roleOf(document, stationId).childRoles })),
    (id) => document.archived.some((entry) => entry.session.id === id),
  )

export type TendyParent = { readonly id: string; readonly by: Placer }

export const requirePlaced = (document: Pick<StateDocument, "stations" | "tendies" | "archived">, by: Placer, placement: Placement): void => {
  const refusal = placementRefusal(treeIn(document), by, placement)
  if (refusal !== undefined) speakably(refusal)
}

type Unplanted<Tendy> = Tendy extends SessionRecord ? Omit<Tendy, "board" | "parentId"> : never

export const withTendyPlanted = (
  document: StateDocument,
  role: string,
  parent: TendyParent | undefined,
  tendy: Unplanted<SessionRecord>,
): StateDocument => {
  if (parent !== undefined) requirePlaced(document, parent.by, { tendy: null, role, parent: parent.id })
  return withTendyAdded(document, role, {
    ...tendy,
    board: starterBoardOf(document, role),
    ...(parent === undefined ? {} : { parentId: parent.id }),
  })
}

const isHomesTendy = (document: StateDocument, id: string): boolean =>
  document.homeGarden.tendy.kind === "tendy" && document.homeGarden.tendy.id === id

const placerOf = (caller: Caller): Placer => {
  if (isPerson(caller)) return { kind: "person" }
  if (caller.kind === "station") return { kind: "role", role: caller.stationId }
  return speakably("A Tendy is given a new parent by the person or a role.")
}

const parentedUnder = (parent: string) => (session: SessionRecord): SessionRecord => {
  const { parentId: _parentId, ...rest } = session
  return parent === HOME_GARDEN_ID ? rest : { ...rest, parentId: parent }
}

const adopted = (input: SessionAdoptInput, caller: Caller) => (document: StateDocument): StateDocument => {
  const held = tendyIn(document, input.id) ?? speakably(`The session "${input.id}" is not on the board.`)
  requirePlaced(document, placerOf(caller), { tendy: input.id, role: held.stationId, parent: input.parent })
  return withTendy(document, input.id, parentedUnder(input.parent))
}

const boardIn = (document: StateDocument, garden: string): GardenBoard =>
  garden === HOME_GARDEN_ID ? document.homeGarden.board : requireTendy(document, garden).session.board

const withBoard = (document: StateDocument, garden: string, board: GardenBoard): StateDocument =>
  garden === HOME_GARDEN_ID
    ? { ...document, homeGarden: { ...document.homeGarden, board } }
    : withTendy(document, garden, (session) => ({ ...session, board }))

const accepted = (outcome: Changed): GardenBoard => {
  if (outcome.kind === "refused") return speakably(outcome.reasons.join(" "))
  return outcome.board
}

const proposerFor = (caller: Caller): Proposer => {
  switch (caller.kind) {
    case "user":
    case "device":
      return { kind: "person" }
    case "agent":
      return { kind: "tendy", sessionId: caller.sessionId }
    case "station":
      return { kind: "role", role: caller.stationId }
  }
}

const tends = (document: StateDocument, tendy: string, garden: string): boolean =>
  isHomesTendy(document, tendy) || (garden !== HOME_GARDEN_ID && growsFrom(treeIn(document).parentOf, garden, tendy))

const proposerOf = (document: StateDocument, caller: Caller, garden: string): Proposer => {
  const by = proposerFor(caller)
  if (by.kind === "tendy" && !tends(document, by.sessionId, garden)) speakably("A Tendy tends only its own garden and the gardens inside it.")
  if (by.kind === "role" && (garden === HOME_GARDEN_ID || !holds(treeIn(document), by.role, garden))) speakably("A role tends only the gardens of the Tendies it holds.")
  return by
}

const proposing = (input: GardenBoardProposeInput, caller: Caller, catalogue: SourceCatalogue, made: { readonly id: string; readonly at: string }) =>
  (document: StateDocument): StateDocument => {
    const board = boardIn(document, input.garden)
    const by = proposerOf(document, caller, input.garden)
    return withBoard(document, input.garden, accepted(withProposal(board, input.edit, { ...made, by }, catalogue)))
  }

const dropping = (input: GardenBoardDropInput, caller: Caller) => (document: StateDocument): StateDocument =>
  withBoard(document, input.garden, accepted(withoutProposal(boardIn(document, input.garden), input.proposal, proposerFor(caller))))

const discarding = (input: GardenBoardInput) => (document: StateDocument): StateDocument =>
  withBoard(document, input.garden, discarded(boardIn(document, input.garden)))

const locking = (input: GardenBoardInput, catalogue: SourceCatalogue) => (document: StateDocument): StateDocument =>
  withBoard(document, input.garden, accepted(locked(boardIn(document, input.garden), catalogue)))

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
  readonly writer: Pick<StateWriter, "current" | "write">
  readonly clock: Pick<Clock, "now">
  readonly mintId: () => string
  readonly homeHere: boolean
  readonly sources: () => SourceCatalogue
  readonly elsewhere: (id: string) => boolean
}): Gardens => {
  const { scope, writer, clock } = options
  const requireBoardHere = (garden: string): void => {
    if (garden === HOME_GARDEN_ID && !options.homeHere) speakably(HOME_ELSEWHERE_MESSAGE)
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
        await commit(proposing(input, caller, options.sources(), { id, at: stamp() }))
        return { id }
      },
      drop: async (input, caller) => {
        requireBoardHere(input.garden)
        await commit(dropping(input, caller))
      },
      discard: async (input, caller) => {
        requirePress(caller, "discards a board's proposals")
        requireBoardHere(input.garden)
        await commit(discarding(input))
      },
      lock: async (input, caller) => {
        requirePress(caller, "locks a board")
        requireBoardHere(input.garden)
        await commit(locking(input, options.sources()))
      },
    },
  }
}
