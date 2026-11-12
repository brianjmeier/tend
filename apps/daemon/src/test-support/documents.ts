import { starterBoard } from "../../../../packages/protocol/src/garden-starter-boards"
import {
  emptyStateDocument,
  type RawLaunchSessionRecord,
  type SessionRecord,
  type StateDocument,
  type StationRecord,
} from "../state/state-document"

type StationFields = Omit<StationRecord, "sessions">

export type RoleDescription = StationFields & { readonly sessions: readonly SessionRecord[] }

type DocumentDescription = Partial<Omit<StateDocument, "stations">> & {
  readonly stations: readonly RoleDescription[]
}

export const sessionRecordOf = (id: string, overrides?: Partial<RawLaunchSessionRecord>): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  displayName: id,
  identityRevision: 0,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "pi" },
  card: { station: null, agent: null },
  asks: [],
  board: starterBoard("garden"),
  ...overrides,
})

export const stationRecordOf = (id: string, overrides?: Partial<StationFields>): StationFields => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  ...overrides,
})

export const stateDocumentOf = (description: DocumentDescription): StateDocument => ({
  ...emptyStateDocument(),
  ...description,
  stations: description.stations.map((role) => ({ ...role, sessions: [...role.sessions] })),
})

export const withStationAdded = (document: StateDocument, role: RoleDescription): StateDocument => ({
  ...document,
  stations: [...document.stations, { ...role, sessions: [...role.sessions] }],
})
