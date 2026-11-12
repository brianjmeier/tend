import type { TendBoardSession, TendBoardSnapshot, TendBoardStation } from "../src/client"
import { starterBoard } from "../src/garden-starter-boards"

export const boardSession = (id: string, overrides?: Partial<TendBoardSession>): TendBoardSession => ({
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

export const boardStation = (id: string, overrides?: Partial<TendBoardStation>): TendBoardStation => ({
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

export const boardSnapshot = (overrides?: Partial<TendBoardSnapshot>): TendBoardSnapshot => ({
  revision: 1,
  homeGarden: { board: starterBoard("home"), tendy: { kind: "none" } },
  stations: [],
  ...overrides,
})
