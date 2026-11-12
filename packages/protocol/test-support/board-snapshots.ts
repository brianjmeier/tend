import type { WireSession, WireSnapshot, WireStation } from "../src/board-snapshot"
import type { TendBoardSession, TendBoardSnapshot, TendBoardStation } from "../src/client"
import { starterBoard } from "../src/garden-starter-boards"

export const wireSession = (id: string, overrides: Partial<WireSession>): WireSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  board: starterBoard("blank"),
  ...overrides,
})

export const wireStation = (id: string, overrides: Partial<WireStation>): WireStation => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions: [],
  frame: null,
  childRoles: [],
  ...overrides,
})

export const wireSnapshot = (overrides: Partial<WireSnapshot>): WireSnapshot => ({
  revision: 1,
  homeGarden: { board: starterBoard("home"), tendy: { kind: "none" } },
  stations: [],
  ...overrides,
})

export const boardSession = (id: string, overrides?: Partial<TendBoardSession>): TendBoardSession => ({ ...wireSession(id, {}), ...overrides })

export const boardStation = (id: string, overrides?: Partial<TendBoardStation>): TendBoardStation => ({ ...wireStation(id, {}), ...overrides })

export const boardSnapshot = (overrides?: Partial<TendBoardSnapshot>): TendBoardSnapshot => ({ ...wireSnapshot({}), ...overrides })
