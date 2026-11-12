import { STARTER_BOARDS, type StarterBoardName } from "../../../../packages/protocol/src/garden-starter-boards"
import { editTemplate, PROPOSALS_PER_BOARD, type SourceCatalogue, type Template } from "../../../../packages/protocol/src/garden-template"
import { speakably } from "../../../../packages/protocol/src/errors"
import { cloneGardenBoard, type GardenBoard, type Proposal, type Proposer } from "../../../../packages/protocol/src/garden-board"
import { adoptionRefusal, decodeHomeTendy, growsFrom, HOME_GARDEN_ID, HOME_MACHINE, parentScopeRefusal, roleRefusal, type HomeTendy, type ParentNamer } from "../../../../packages/protocol/src/garden-tree"
import type {
  GardenBoardDropInput,
  GardenBoardInput,
  GardenBoardProposeInput,
  GardenHomeSetInput,
  SessionAdoptInput,
} from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Clock } from "../runtime/timers"
import { holdingStationOf, type SessionRecord, type StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { isPerson, type Caller } from "../transport/caller"

export const GARDENS_SHUTDOWN_MESSAGE = "The Tend daemon is stopping; no garden was changed."

export const HOME_ELSEWHERE_MESSAGE = "Home's board and Home's Tendy live on the machine Tend is read from."

export type GardenRole = { readonly starterBoard: StarterBoardName; readonly childRoles: readonly string[] }

export const UNDECLARED_ROLE: GardenRole = { starterBoard: "blank", childRoles: [] }

export const boardOfRole = (role: GardenRole): GardenBoard => ({ template: structuredClone(STARTER_BOARDS[role.starterBoard]), proposals: [] })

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

type Roles = (stationId: string) => GardenRole

const heldTendy = (document: Pick<StateDocument, "stations">, id: string): Held | undefined => {
  const station = document.stations.find((candidate) => candidate.sessions.some((session) => session.id === id))
  const session = station?.sessions.find((candidate) => candidate.id === id)
  return station === undefined || session === undefined ? undefined : { stationId: station.id, session }
}

const requireTendy = (document: Pick<StateDocument, "stations">, id: string): Held =>
  heldTendy(document, id) ?? speakably(`There is no Tendy "${id}".`)

const lookupsIn = (document: Pick<StateDocument, "stations">) => ({
  holderOf: (id: string) => holdingStationOf(document, id),
  parentOf: (id: string) => heldTendy(document, id)?.session.parentId,
})

const startedFrom = (document: Pick<StateDocument, "stations">, id: string, ancestor: string): boolean =>
  growsFrom(lookupsIn(document).parentOf, id, ancestor)

const requireInScope = (document: Pick<StateDocument, "stations">, namer: ParentNamer, placed: { readonly tendy: string | null; readonly parent: string }): void => {
  const refusal = parentScopeRefusal(namer, lookupsIn(document), placed)
  if (refusal !== undefined) speakably(refusal)
}

export type TendyParent = { readonly id: string; readonly namedBy: ParentNamer }

const requireOffered = (document: Pick<StateDocument, "stations">, parent: string, role: string, roles: Roles): void => {
  const holder = heldTendy(document, parent)
  if (holder === undefined) return
  const refusal = roleRefusal(holder.stationId, roles(holder.stationId).childRoles, role)
  if (refusal !== undefined) speakably(refusal)
}

const requireNotArchived = (document: Pick<StateDocument, "archived">, parent: string, otherwise: string): void => {
  if (document.archived.some((entry) => entry.session.id === parent)) speakably(`The Tendy "${parent}" is archived. Restore it first, or ${otherwise} this one under another Tendy.`)
}

export const requireStartable = (document: Pick<StateDocument, "stations" | "archived">, parent: TendyParent | undefined, role: string, roles: Roles): void => {
  if (parent === undefined) return
  requireNotArchived(document, parent.id, "start")
  requireInScope(document, parent.namedBy, { tendy: null, parent: parent.id })
  requireOffered(document, parent.id, role, roles)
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

const namerOf = (caller: Caller): ParentNamer => {
  if (isPerson(caller)) return { kind: "person" }
  if (caller.kind === "station") return { kind: "role", role: caller.stationId }
  if (caller.kind === "agent") return { kind: "tendy", id: caller.sessionId }
  return speakably("A Tendy is given a new parent by the person, a role or a Tendy.")
}

const adopted = (input: SessionAdoptInput, caller: Caller, roles: Roles) => (document: StateDocument): StateDocument => {
  const held = heldTendy(document, input.id) ?? speakably(`The session "${input.id}" is not on the board.`)
  requireNotArchived(document, input.parent, "move")
  requireInScope(document, namerOf(caller), { tendy: input.id, parent: input.parent })
  const refusal = adoptionRefusal(lookupsIn(document).parentOf, input.id, input.parent)
  if (refusal !== undefined) speakably(refusal)
  const parent = input.parent === HOME_GARDEN_ID ? undefined : input.parent
  if (parent !== undefined) requireOffered(document, parent, held.stationId, roles)
  return {
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => (session.id === input.id ? withParent(session, parent) : session)),
    })),
  }
}

const boardIn = (document: StateDocument, garden: string): GardenBoard =>
  garden === HOME_GARDEN_ID ? document.homeGarden.board : requireTendy(document, garden).session.board

const withBoard = (document: StateDocument, garden: string, board: GardenBoard): StateDocument =>
  garden === HOME_GARDEN_ID
    ? { ...document, homeGarden: { ...document.homeGarden, board } }
    : {
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => (session.id === garden ? { ...session, board } : session)),
        })),
      }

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
  if (garden !== HOME_GARDEN_ID && heldTendy(document, garden)?.stationId === role) return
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
  withBoard(document, input.garden, { ...boardIn(document, input.garden), proposals: [] })

const locked = (input: GardenBoardInput, catalogue: SourceCatalogue) => (document: StateDocument): StateDocument => {
  const pending = pendingOf(boardIn(document, input.garden), catalogue)
  if (pending.stale.length > 0) speakably(`${pending.stale.join(" ")} Drop it, then lock.`)
  return withBoard(document, input.garden, { template: pending.template, proposals: [] })
}

const homeSet = (tendy: HomeTendy, elsewhere: (id: string) => boolean) => (document: StateDocument): StateDocument => {
  if (tendy.kind === "tendy" && heldTendy(document, tendy.id) === undefined && !elsewhere(tendy.id)) speakably(`There is no Tendy "${tendy.id}".`)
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
  readonly roles: Roles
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
      await commit(adopted(input, caller, options.roles))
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
