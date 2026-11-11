import { speakably } from "../../../../packages/protocol/src/errors"
import {
  gardenIsKnown,
  gardenNameRefusal,
  HOME_GARDEN_ID,
  type GardenParent,
} from "../../../../packages/protocol/src/garden-tree"
import type {
  GardenPlantInput,
  GardenRemoveInput,
  GardenRenameInput,
  SessionTransplantInput,
} from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Clock } from "../runtime/timers"
import type { GardenRecord, SessionRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { isPerson, type Caller } from "../transport/caller"

export const GARDENS_SHUTDOWN_MESSAGE = "The Tend daemon is stopping; no garden was changed."

export const GARDENS_FOLLOW_HOST_MESSAGE =
  "Gardens are planted on the machine Tend is read from; this machine runs sessions in the gardens it names."

export type GardenTreeHolding = "owns" | "follows-host"

export const gardenTreeHoldingOf = (machineId: string): GardenTreeHolding =>
  machineId === "local" ? "owns" : "follows-host"

export type Gardens = {
  plant(input: GardenPlantInput, caller: Caller): Promise<{ id: string }>
  rename(input: GardenRenameInput, caller: Caller): Promise<void>
  remove(input: GardenRemoveInput, caller: Caller): Promise<void>
  transplant(input: SessionTransplantInput, caller: Caller): Promise<void>
}

type GardenWorld = Pick<StateDocument, "gardens" | "stations">

const heldSessions = (document: Pick<StateDocument, "stations">): SessionRecord[] =>
  document.stations.flatMap((station) => station.sessions)

const heldSession = (document: Pick<StateDocument, "stations">, id: string): SessionRecord | undefined =>
  heldSessions(document).find((session) => session.id === id)

const requireName = (name: string): void => {
  const refusal = gardenNameRefusal(name)
  if (refusal !== undefined) speakably(refusal)
}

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

export const gardenForSpawn = (
  holding: GardenTreeHolding,
  document: GardenWorld,
  spawn: { readonly garden?: string; readonly parent?: string },
): string => {
  const parentGarden = spawn.parent === undefined ? undefined : heldSession(document, spawn.parent)?.gardenId
  if (parentGarden !== undefined && spawn.garden !== undefined && spawn.garden !== parentGarden) {
    speakably(`A session started by "${spawn.parent}" lands in its garden "${parentGarden}", not "${spawn.garden}".`)
  }
  const garden = parentGarden ?? spawn.garden ?? HOME_GARDEN_ID
  if (holding === "owns" && !gardenIsKnown(document.gardens, garden)) speakably(`There is no garden "${garden}" to start a session in.`)
  return garden
}

const planted = (garden: GardenRecord, caller: Caller) => (document: StateDocument): StateDocument => {
  const parentId = garden.parent.kind === "home" ? HOME_GARDEN_ID : garden.parent.id
  if (!gardenIsKnown(document.gardens, parentId)) speakably(`There is no garden "${parentId}" to plant in.`)
  if (caller.kind === "agent" && agentGarden(document, caller.sessionId) !== parentId) {
    speakably("An agent plants only inside its own garden.")
  }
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
  if (heldSession(document, input.id) === undefined) speakably(`The session "${input.id}" is not on the board.`)
  if (holding === "owns" && !gardenIsKnown(document.gardens, input.gardenId)) speakably(`There is no garden "${input.gardenId}".`)
  return {
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => (session.id === input.id ? { ...session, gardenId: input.gardenId } : session)),
    })),
  }
}

export const createGardens = (options: {
  readonly scope: DaemonScope
  readonly writer: StateWriter
  readonly clock: Pick<Clock, "now">
  readonly mintId: () => string
  readonly machineId: string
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
  return {
    plant: async (input, caller) => {
      requireTree()
      requireName(input.name)
      const garden: GardenRecord = {
        id: `garden-${options.mintId()}`,
        name: input.name,
        parent: parentOf(input.parent),
        machine: options.machineId,
        createdAt: new Date(clock.now()).toISOString(),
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
  }
}
