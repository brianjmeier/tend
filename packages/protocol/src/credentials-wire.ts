/**
 * `credentials.list` on the wire (CFG-05): per host, each declared
 * credential's name, whether it is entered, and the stations that declare
 * it — never a value. Decoding rebuilds every object from those fields
 * alone, so nothing else a far daemon answers crosses a hop.
 */

import { decoderWith } from "./decode"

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

const { refuse, expectRecord, expectString, expectBoolean } = decoderWith(() => {
  throw new Error("The credentials listing was refused.")
})

const listOf = <Item>(value: unknown, item: (entry: unknown) => Item): Item[] =>
  Array.isArray(value) ? value.map(item) : refuse("list")

const stationOf = (value: unknown): CredentialStation => {
  const station = expectRecord(value, "station")
  return { id: expectString(station.id, "id"), writable: expectBoolean(station.writable, "writable") }
}

const statusOf = (value: unknown): CredentialStatus => {
  const status = expectRecord(value, "credential")
  return { name: expectString(status.name, "name"), entered: expectBoolean(status.entered, "entered"), stations: listOf(status.stations, stationOf) }
}

const hostOf = (value: unknown): CredentialHost => {
  const host = expectRecord(value, "host")
  return { machine: expectString(host.machine, "machine"), local: expectBoolean(host.local, "local"), credentials: listOf(host.credentials, statusOf) }
}

const unreachableOf = (value: unknown): CredentialListing["unreachable"][number] => {
  const entry = expectRecord(value, "unreachable")
  return { machineId: expectString(entry.machineId, "machineId"), detail: expectString(entry.detail, "detail") }
}

export const decodeCredentialListing = (value: unknown): CredentialListing => {
  const listing = expectRecord(value, "listing")
  return { hosts: listOf(listing.hosts, hostOf), unreachable: listOf(listing.unreachable, unreachableOf) }
}
