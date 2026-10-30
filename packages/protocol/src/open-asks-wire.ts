import { decoderWith, expectKeys, type Refuse } from "./decode"
import { decodeSessionAsks, type SessionAsk } from "./session-ask"
import type { MachineUnreachable } from "./agents-wire"

export const OPEN_ASKS_PROCEDURE = "sessions.openAsks"

export type OpenAskSession = {
  readonly id: string
  readonly displayName: string
  readonly stationId: string
  readonly stationTitle: string
  readonly asks: readonly SessionAsk[]
}

export type OpenAsksHost = { readonly machine: string; readonly local: boolean; readonly sessions: readonly OpenAskSession[] }

export type OpenAsksListing = { readonly hosts: readonly OpenAsksHost[]; readonly unreachable: readonly MachineUnreachable[] }

const refuse: Refuse = (detail) => {
  throw new Error(`The open questions listing was refused: ${detail}`)
}

const d = decoderWith(refuse)

const listAt = (value: unknown, where: string): readonly unknown[] => (Array.isArray(value) ? value : refuse(`${where} must be an array`))

const decodeSession = (value: unknown, where: string): OpenAskSession => {
  const session = d.expectRecord(value, where)
  expectKeys(session, ["id", "displayName", "stationId", "stationTitle", "asks"], ["board"], where, refuse)
  return {
    id: d.expectNonEmptyString(session.id, `${where}.id`),
    displayName: d.expectString(session.displayName, `${where}.displayName`),
    stationId: d.expectNonEmptyString(session.stationId, `${where}.stationId`),
    stationTitle: d.expectString(session.stationTitle, `${where}.stationTitle`),
    asks: decodeSessionAsks(session.asks, `${where}.asks`, refuse),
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
