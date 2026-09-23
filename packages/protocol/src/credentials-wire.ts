/**
 * `credentials.list` on the wire (CFG-05): per host, each declared
 * credential's name, whether it is entered, and the stations that declare
 * it — never a value. Decoding rebuilds every object from those fields
 * alone, so nothing else a far daemon answers crosses a hop.
 */

import { isRecord } from "./wire-vocabulary"

export type CredentialStation = { readonly id: string; readonly writable: boolean }

export type CredentialStatus = {
  readonly name: string
  readonly entered: boolean
  readonly stations: readonly CredentialStation[]
}

export type CredentialHost = {
  readonly machine: string
  /** The host answering is the one the reader asked: only here is a value entered. */
  readonly local: boolean
  readonly credentials: readonly CredentialStatus[]
}

export type CredentialListing = {
  readonly hosts: readonly CredentialHost[]
  readonly unreachable: readonly { readonly machineId: string; readonly detail: string }[]
}

const refused = (): never => {
  throw new Error("The credentials listing was refused.")
}

const stringOf = (value: unknown): string => (typeof value === "string" ? value : refused())

const booleanOf = (value: unknown): boolean => (typeof value === "boolean" ? value : refused())

const recordOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : refused())

const listOf = <Item>(value: unknown, item: (entry: unknown) => Item): Item[] =>
  Array.isArray(value) ? value.map(item) : refused()

const stationOf = (value: unknown): CredentialStation => {
  const station = recordOf(value)
  return { id: stringOf(station.id), writable: booleanOf(station.writable) }
}

const statusOf = (value: unknown): CredentialStatus => {
  const status = recordOf(value)
  return { name: stringOf(status.name), entered: booleanOf(status.entered), stations: listOf(status.stations, stationOf) }
}

const hostOf = (value: unknown): CredentialHost => {
  const host = recordOf(value)
  return { machine: stringOf(host.machine), local: booleanOf(host.local), credentials: listOf(host.credentials, statusOf) }
}

const unreachableOf = (value: unknown): CredentialListing["unreachable"][number] => {
  const entry = recordOf(value)
  return { machineId: stringOf(entry.machineId), detail: stringOf(entry.detail) }
}

export const decodeCredentialListing = (value: unknown): CredentialListing => {
  const listing = recordOf(value)
  return { hosts: listOf(listing.hosts, hostOf), unreachable: listOf(listing.unreachable, unreachableOf) }
}
