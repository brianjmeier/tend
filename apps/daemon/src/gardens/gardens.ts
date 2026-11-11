import { editTemplate, type SourceCatalogue, type Template } from "../../../../packages/gardens/src/template"
import { speakably } from "../../../../packages/protocol/src/errors"
import { cloneGardenBoard, type GardenBoard, type Proposal, type Proposer } from "../../../../packages/protocol/src/garden-board"
import {
  gardenIsKnown,
  gardenNameRefusal,
  HOME_GARDEN_ID,
  roleRefusal,
  type GardenParent,
} from "../../../../packages/protocol/src/garden-tree"
import type {
  GardenBoardDropInput,
  GardenBoardInput,
  GardenBoardProposeInput,
  GardenPlantInput,
  GardenRemoveInput,
  GardenRenameInput,
  GardenRolesSetInput,
  SessionTransplantInput,
} from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Clock } from "../runtime/timers"
import type { GardenRecord, SessionRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { isPerson, type Caller } from "../transport/caller"
import { STARTER_BOARDS } from "./starter-boards"

export const GARDENS_SHUTDOWN_MESSAGE = "The Tend daemon is stopping; no garden was changed."

export const GARDENS_FOLLOW_HOST_MESSAGE =
  "Gardens are planted on the machine Tend is read from; this machine runs sessions in the gardens it names."

export type GardenTreeHolding = "owns" | "follows-host"

export const gardenTreeHoldingOf = (machineId: string): GardenTreeHolding =>
  machineId === "local" ? "owns" : "follows-host"

export type GardenBoards = {
  read(input: GardenBoardInput): GardenBoard
  propose(input: GardenBoardProposeInput, caller: Caller): Promise<{ id: string }>
  drop(input: GardenBoardDropInput, caller: Caller): Promise<void>
  discard(input: GardenBoardInput, caller: Caller): Promise<void>
  lock(input: GardenBoardInput, caller: Caller): Promise<void>
}

export type Gardens = {
  plant(input: GardenPlantInput, caller: Caller): Promise<{ id: string }>
  rename(input: GardenRenameInput, caller: Caller): Promise<void>
  remove(input: GardenRemoveInput, caller: Caller): Promise<void>
  transplant(input: SessionTransplantInput, caller: Caller): Promise<void>
  setRoles(input: GardenRolesSetInput, caller: Caller): Promise<void>
  boards: GardenBoards
}

type GardenWorld = Pick<StateDocument, "gardens" | "stations">

const heldSessions = (document: Pick<StateDocument, "stations">): SessionRecord[] =>
  document.stations.flatMap((station) => station.sessions)

const heldSession = (document: Pick<StateDocument, "stations">, id: string): SessionRecord | undefined =>
  heldSessions(document).find((session) => session.id === id)

const stationHolding = (document: Pick<StateDocument, "stations">, id: string): string | undefined =>
  document.stations.find((station) => station.sessions.some((session) => session.id === id))?.id

const requireName = (name: string): void => {
  const refusal = gardenNameRefusal(name)
  if (refusal !== undefined) speakably(refusal)
}

const requireRoles = (roles: unknown): readonly string[] => {
  if (!Array.isArray(roles) || roles.some((role) => typeof role !== "string" || role === "")) speakably("A garden's roles are station ids.")
  const repeated = roles.find((role, index) => roles.indexOf(role) !== index)
  if (repeated !== undefined) speakably(`The role "${repeated}" is named twice.`)
  return roles
}

const requireStarter = (starter: string): Template =>
  STARTER_BOARDS[starter] ?? speakably(`There is no starter board "${starter}". The starters are: ${Object.keys(STARTER_BOARDS).join(", ")}.`)

const requirePlanted = (document: GardenWorld, id: string): GardenRecord =>
  document.gardens.find((garden) => garden.id === id) ?? speakably(`There is no garden "${id}".`)

const parentOf = (id: string): GardenParent => (id === HOME_GARDEN_ID ? { kind: "home" } : { kind: "garden", id })

const isWithin = (document: GardenWorld, id: string, ancestor: string): boolean => {
  if (id === ancestor) return true
  const garden = document.gardens.find((candidate) => candidate.id === id)
  if (garden === undefined || garden.parent.kind === "home") return ancestor === HOME_GARDEN_ID
  return isWithin(document, garden.parent.id, ancestor)
}

const agentGarden = (document: GardenWorld, sessionId: string): string =>
  heldSession(document, sessionId)?.gardenId ?? speakably(`The session "${sessionId}" is not on the board.`)

const requireTends = (document: GardenWorld, caller: Caller, id: string): void => {
  if (caller.kind !== "agent") return
  if (!isWithin(document, id, agentGarden(document, caller.sessionId))) {
    speakably("An agent tends only its own garden and the gardens inside it.")
  }
}

const offers = (document: GardenWorld, gardenId: string, stationId: string): boolean => {
  const garden = document.gardens.find((candidate) => candidate.id === gardenId)
  return garden === undefined || garden.roles.includes(stationId)
}

export const requireOffered = (document: GardenWorld, gardenId: string, stationId: string): void => {
  const refusal = roleRefusal(document.gardens, gardenId, stationId)
  if (refusal !== undefined) speakably(refusal)
}

export const gardenForSpawn = (
  holding: GardenTreeHolding,
  document: GardenWorld,
  spawn: { readonly garden?: string; readonly parent?: string },
  stationId: string,
): string => {
  const parentGarden = spawn.parent === undefined ? undefined : heldSession(document, spawn.parent)?.gardenId
  if (parentGarden !== undefined && spawn.garden !== undefined && spawn.garden !== parentGarden) {
    speakably(`A session started by "${spawn.parent}" lands in its garden "${parentGarden}", not "${spawn.garden}".`)
  }
  const garden = parentGarden ?? spawn.garden ?? HOME_GARDEN_ID
  if (holding === "owns" && !gardenIsKnown(document.gardens, garden)) speakably(`There is no garden "${garden}" to start a session in.`)
  requireOffered(document, garden, stationId)
  return garden
}

const requireAgentOffers = (document: GardenWorld, caller: Caller, roles: readonly string[]): void => {
  if (caller.kind !== "agent") return
  const own = agentGarden(document, caller.sessionId)
  const beyond = roles.filter((role) => !offers(document, own, role))
  if (beyond.length > 0) speakably(`An agent plants a garden offering only roles its own garden offers; not ${beyond.join(", ")}.`)
}

const planted = (garden: GardenRecord, caller: Caller) => (document: StateDocument): StateDocument => {
  const parentId = garden.parent.kind === "home" ? HOME_GARDEN_ID : garden.parent.id
  if (!gardenIsKnown(document.gardens, parentId)) speakably(`There is no garden "${parentId}" to plant in.`)
  if (caller.kind === "agent" && agentGarden(document, caller.sessionId) !== parentId) {
    speakably("An agent plants only inside its own garden.")
  }
  requireAgentOffers(document, caller, garden.roles)
  return { ...document, gardens: [...document.gardens, garden] }
}

const renamed = (input: GardenRenameInput, caller: Caller) => (document: StateDocument): StateDocument => {
  if (input.id === HOME_GARDEN_ID) speakably("Home keeps its name.")
  requirePlanted(document, input.id)
  requireTends(document, caller, input.id)
  return {
    ...document,
    gardens: document.gardens.map((garden) => (garden.id === input.id ? { ...garden, name: input.name } : garden)),
  }
}

const removed = (input: GardenRemoveInput, caller: Caller) => (document: StateDocument): StateDocument => {
  if (input.id === HOME_GARDEN_ID) speakably("Home is the root garden; it is never removed.")
  const garden = requirePlanted(document, input.id)
  requireTends(document, caller, input.id)
  if (document.gardens.some((candidate) => candidate.parent.kind === "garden" && candidate.parent.id === input.id)) {
    speakably(`The garden "${garden.name}" still holds gardens; remove them first.`)
  }
  if (heldSessions(document).some((session) => session.gardenId === input.id)) {
    speakably(`The garden "${garden.name}" still holds sessions; transplant or archive them first.`)
  }
  return {
    ...document,
    gardens: document.gardens.filter((candidate) => candidate.id !== input.id),
    archived: document.archived.map((entry) =>
      entry.session.gardenId === input.id ? { ...entry, session: { ...entry.session, gardenId: HOME_GARDEN_ID } } : entry),
  }
}

const transplanted = (holding: GardenTreeHolding, input: SessionTransplantInput) => (document: StateDocument): StateDocument => {
  const stationId = stationHolding(document, input.id) ?? speakably(`The session "${input.id}" is not on the board.`)
  if (holding === "owns" && !gardenIsKnown(document.gardens, input.gardenId)) speakably(`There is no garden "${input.gardenId}".`)
  requireOffered(document, input.gardenId, stationId)
  return {
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => (session.id === input.id ? { ...session, gardenId: input.gardenId } : session)),
    })),
  }
}

const rolesSet = (input: GardenRolesSetInput, roles: readonly string[]) => (document: StateDocument): StateDocument => {
  if (input.id === HOME_GARDEN_ID) speakably("Home offers every role.")
  const garden = requirePlanted(document, input.id)
  const held = document.stations
    .filter((station) => !roles.includes(station.id) && station.sessions.some((session) => session.gardenId === input.id))
    .map((station) => station.id)
  if (held.length > 0) speakably(`The garden "${garden.name}" still holds Tendies in ${held.join(", ")}; move them first.`)
  return { ...document, gardens: document.gardens.map((candidate) => (candidate.id === input.id ? { ...candidate, roles } : candidate)) }
}

const boardIn = (document: StateDocument, gardenId: string): GardenBoard =>
  gardenId === HOME_GARDEN_ID ? document.homeGarden.board : requirePlanted(document, gardenId).board

const withBoard = (document: StateDocument, gardenId: string, board: GardenBoard): StateDocument =>
  gardenId === HOME_GARDEN_ID
    ? { ...document, homeGarden: { board } }
    : { ...document, gardens: document.gardens.map((garden) => (garden.id === gardenId ? { ...garden, board } : garden)) }

type Pending = { readonly template: Template; readonly stale: readonly string[] }

const pendingOf = (board: GardenBoard, catalogue: SourceCatalogue): Pending =>
  board.proposals.reduce<Pending>((pending, proposal) => {
    const outcome = editTemplate(pending.template, proposal.edit, catalogue)
    if (outcome.kind === "edited") return { ...pending, template: outcome.template }
    return { ...pending, stale: [...pending.stale, `The proposal "${proposal.id}" no longer applies: ${outcome.reasons.join(" ")}`] }
  }, { template: board.template, stale: [] })

const proposerOf = (document: GardenWorld, caller: Caller, gardenId: string): Proposer => {
  if (isPerson(caller)) return { kind: "person" }
  if (caller.kind !== "agent") speakably("A board change is proposed by the person or a Tendy.")
  requireTends(document, caller, gardenId)
  return { kind: "tendy", sessionId: caller.sessionId }
}

const proposed = (input: GardenBoardProposeInput, caller: Caller, catalogue: SourceCatalogue, made: { readonly id: string; readonly at: string }) =>
  (document: StateDocument): StateDocument => {
    const board = boardIn(document, input.garden)
    const by = proposerOf(document, caller, input.garden)
    const outcome = editTemplate(pendingOf(board, catalogue).template, input.edit, catalogue)
    if (outcome.kind === "refused") speakably(`The proposal does not apply: ${outcome.reasons.join(" ")}`)
    const proposal: Proposal = { id: made.id, edit: outcome.edit, by, at: made.at }
    return withBoard(document, input.garden, { ...board, proposals: [...board.proposals, proposal] })
  }

const mayDrop = (caller: Caller, proposal: Proposal): boolean =>
  isPerson(caller) || (caller.kind === "agent" && proposal.by.kind === "tendy" && proposal.by.sessionId === caller.sessionId)

const dropped = (input: GardenBoardDropInput, caller: Caller) => (document: StateDocument): StateDocument => {
  const board = boardIn(document, input.garden)
  const proposal = board.proposals.find((candidate) => candidate.id === input.proposal)
  if (proposal === undefined) {
    const known = board.proposals.length === 0 ? "The board holds no proposals." : `The proposals are: ${board.proposals.map((each) => each.id).join(", ")}.`
    speakably(`There is no proposal "${input.proposal}". ${known}`)
  }
  if (!mayDrop(caller, proposal)) speakably("A proposal is dropped by the person or the Tendy that made it.")
  return withBoard(document, input.garden, { ...board, proposals: board.proposals.filter((candidate) => candidate.id !== input.proposal) })
}

const discarded = (input: GardenBoardInput) => (document: StateDocument): StateDocument =>
  withBoard(document, input.garden, { ...boardIn(document, input.garden), proposals: [] })

const locked = (input: GardenBoardInput, catalogue: SourceCatalogue) => (document: StateDocument): StateDocument => {
  const pending = pendingOf(boardIn(document, input.garden), catalogue)
  if (pending.stale.length > 0) speakably(`${pending.stale.join(" ")} Drop it, then lock.`)
  return withBoard(document, input.garden, { template: pending.template, proposals: [] })
}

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
}): Gardens => {
  const { scope, writer, clock } = options
  const holding = gardenTreeHoldingOf(options.machineId)
  const requireTree = (): void => {
    if (holding === "follows-host") speakably(GARDENS_FOLLOW_HOST_MESSAGE)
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
    plant: async (input, caller) => {
      requireTree()
      requireName(input.name)
      const template = requireStarter(input.starter)
      const garden: GardenRecord = {
        id: `garden-${options.mintId()}`,
        name: input.name,
        parent: parentOf(input.parent),
        machine: options.machineId,
        createdAt: stamp(),
        board: { template: structuredClone(template), proposals: [] },
        roles: requireRoles(input.roles),
      }
      await commit(planted(garden, caller))
      return { id: garden.id }
    },
    rename: async (input, caller) => {
      requireTree()
      requireName(input.name)
      await commit(renamed(input, caller))
    },
    remove: async (input, caller) => {
      requireTree()
      await commit(removed(input, caller))
    },
    transplant: async (input, caller) => {
      if (!isPerson(caller)) speakably("Only the person moves a session to another garden.")
      await commit(transplanted(holding, input))
    },
    setRoles: async (input, caller) => {
      requireTree()
      requirePress(caller, "sets the roles a garden offers")
      await commit(rolesSet(input, requireRoles(input.roles)))
    },
    boards: {
      read: (input) => {
        requireTree()
        return cloneGardenBoard(boardIn(writer.current(), input.garden))
      },
      propose: async (input, caller) => {
        requireTree()
        const id = `proposal-${options.mintId()}`
        await commit(proposed(input, caller, options.sources(), { id, at: stamp() }))
        return { id }
      },
      drop: async (input, caller) => {
        requireTree()
        await commit(dropped(input, caller))
      },
      discard: async (input, caller) => {
        requireTree()
        requirePress(caller, "discards a board's proposals")
        await commit(discarded(input))
      },
      lock: async (input, caller) => {
        requireTree()
        requirePress(caller, "locks a board")
        await commit(locked(input, options.sources()))
      },
    },
  }
}
