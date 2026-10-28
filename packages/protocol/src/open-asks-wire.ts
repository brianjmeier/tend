import { decoderWith, expectKeys, type Refuse } from "./decode"
import { decodeSessionAsks, type SessionAsk } from "./session-ask"
import type { MachineUnreachable } from "./agents-wire"

export const OPEN_ASKS_PROCEDURE = "sessions.openAsks"

/** The board a session's questions sit on, and the asks answered there
 *  in a draft still waiting for that board's Send. */
export type OpenAskBoard = { readonly id: string; readonly name: string; readonly drafted: readonly string[] }

export type OpenAskSession = {
  readonly id: string
  readonly displayName: string
  readonly stationId: string
  readonly stationTitle: string
  readonly asks: readonly SessionAsk[]
  readonly board: OpenAskBoard | null
}

export type OpenAsksHost = { readonly machine: string; readonly local: boolean; readonly sessions: readonly OpenAskSession[] }

export type OpenAsksListing = { readonly hosts: readonly OpenAsksHost[]; readonly unreachable: readonly MachineUnreachable[] }

const refuse: Refuse = (detail) => {
  throw new Error(`The open questions listing was refused: ${detail}`)
}

const d = decoderWith(refuse)

const listAt = (value: unknown, where: string): readonly unknown[] => (Array.isArray(value) ? value : refuse(`${where} must be an array`))

const decodeBoard = (value: unknown, where: string): OpenAskBoard | null => {
  if (value === null || value === undefined) return null
  const board = d.expectExactRecord(value, ["id", "name", "drafted"], where)
  return {
    id: d.expectNonEmptyString(board.id, `${where}.id`),
    name: d.expectString(board.name, `${where}.name`),
    drafted: listAt(board.drafted, `${where}.drafted`).map((entry, index) => d.expectNonEmptyString(entry, `${where}.drafted[${index}]`)),
  }
}

const decodeSession = (value: unknown, where: string): OpenAskSession => {
  const session = d.expectRecord(value, where)
  expectKeys(session, ["id", "displayName", "stationId", "stationTitle", "asks"], ["board"], where, refuse)
  return {
    id: d.expectNonEmptyString(session.id, `${where}.id`),
    displayName: d.expectString(session.displayName, `${where}.displayName`),
    stationId: d.expectNonEmptyString(session.stationId, `${where}.stationId`),
    stationTitle: d.expectString(session.stationTitle, `${where}.stationTitle`),
    asks: decodeSessionAsks(session.asks, `${where}.asks`, refuse),
    board: decodeBoard(session.board, `${where}.board`),
  }
}

export const decodeOpenAsksListing = (value: unknown): OpenAsksListing => {
  const listing = d.expectExactRecord(value, ["hosts", "unreachable"], "listing")
  return {
    hosts: listAt(listing.hosts, "hosts").map((entry, index) => {
      const host = d.expectExactRecord(entry, ["machine", "local", "sessions"], `hosts[${index}]`)
      return {
        machine: d.expectNonEmptyString(host.machine, `hosts[${index}].machine`),
        local: d.expectBoolean(host.local, `hosts[${index}].local`),
        sessions: listAt(host.sessions, `hosts[${index}].sessions`).map((session, at) => decodeSession(session, `hosts[${index}].sessions[${at}]`)),
      }
    }),
    unreachable: listAt(listing.unreachable, "unreachable").map((entry, index) => {
      const unreachable = d.expectExactRecord(entry, ["machineId", "detail"], `unreachable[${index}]`)
      return {
        machineId: d.expectNonEmptyString(unreachable.machineId, `unreachable[${index}].machineId`),
        detail: d.expectString(unreachable.detail, `unreachable[${index}].detail`),
      }
    }),
  }
}
