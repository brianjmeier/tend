import { starterBoard } from "../../../../packages/protocol/src/garden-starter-boards"
import {
  emptyStateDocument,
  type HeldSessionRecord,
  type RawLaunchSessionRecord,
  type SessionRecord,
  type StateDocument,
  type StationRecord,
} from "../state/state-document"

export type RoleDescription = StationRecord & { readonly sessions: readonly SessionRecord[] }

type DocumentDescription = Partial<Omit<StateDocument, "stations" | "tendies">> & {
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

export const stationRecordOf = (id: string, overrides?: Partial<StationRecord>): StationRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  ...overrides,
})

const stationOf = ({ sessions: _sessions, ...station }: RoleDescription): StationRecord => station

const tendiesOf = (role: RoleDescription): HeldSessionRecord[] =>
  role.sessions.map((session) => ({ stationId: role.id, session }))

export const stateDocumentOf = (description: DocumentDescription): StateDocument => ({
  ...emptyStateDocument(),
  ...description,
  stations: description.stations.map(stationOf),
  tendies: description.stations.flatMap(tendiesOf),
})

export const withStationAdded = (document: StateDocument, role: RoleDescription): StateDocument => ({
  ...document,
  stations: [...document.stations, stationOf(role)],
  tendies: [...document.tendies, ...tendiesOf(role)],
})
