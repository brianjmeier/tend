/**
 * Provider credentials (CFG-05): the host's own store and the station's hand
 * on it. Each daemon holds the credentials of the stations it hosts; a value
 * never rides the machine link, the board, the ledger or the log.
 */

import { mkdir, readFile } from "node:fs/promises"
import { join } from "node:path"

import type { DeclaredCredential, Tend } from "../../../../packages/tend/src/index"
import { STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { writeOwnerFile } from "../state/owner-file"

/** Where values are kept. The file backend is today's; a keychain backend
 *  fills the same two calls. */
export type CredentialBackend = {
  read(name: string): Promise<string | undefined>
  write(name: string, value: string): Promise<void>
}

export type StationCredentialDeclarations = {
  readonly stationId: string
  readonly credentials: readonly DeclaredCredential[]
}

export type CredentialRow = {
  readonly name: string
  readonly entered: boolean
  readonly stations: readonly { readonly id: string; readonly writable: boolean }[]
}

const VALUE_AT_MOST = 65536
const VALUE_REFUSAL = `A credential's value must be a non-empty string of at most ${VALUE_AT_MOST} characters.`

const refuse = (message: string): never => {
  throw new Error(message)
}

const expectStoreKey = (name: string): string =>
  STATION_ID.test(name)
    ? name
    : refuse(`The credential name ${JSON.stringify(name)} must be letters, digits, hyphens or underscores — no dots, no spaces.`)

const expectValue = (value: unknown): string =>
  typeof value === "string" && value.length > 0 && value.length <= VALUE_AT_MOST
    ? value
    : refuse(VALUE_REFUSAL)

export const credentialsDirectoryOf = (stateDirectory: string): string =>
  join(stateDirectory, "credentials")

export const openCredentialFiles = (directory: string): CredentialBackend => ({
  read: async (name) => {
    const path = join(directory, expectStoreKey(name))
    try {
      return await readFile(path, "utf8")
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
      throw error
    }
  },
  write: async (name, value) => {
    const path = join(directory, expectStoreKey(name))
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await writeOwnerFile(path, value, 0o600)
  },
})

const quotedList = (ids: readonly string[]): string =>
  ids.map((id) => `"${id}"`).join(" and ")

const writersOf = (hosted: readonly StationCredentialDeclarations[], name: string): string[] =>
  hosted
    .filter((station) => station.credentials.some((entry) => entry.name === name && entry.writable))
    .map((station) => station.stationId)
    .sort()

/** One station's `tend.credentials`, reading and writing its host's store. */
export const stationCredentials = (options: {
  readonly station: StationCredentialDeclarations
  readonly backend: CredentialBackend
  /** Every station this host runs, read at the moment of a write. */
  readonly hosted: () => readonly StationCredentialDeclarations[]
}): Tend["credentials"] => {
  const { station, backend } = options
  const expectDeclared = (name: string): void => {
    if (!station.credentials.some((entry) => entry.name === name)) {
      refuse(`The credential "${name}" is not one "${station.stationId}" declares; add it to credentials in defineStation.`)
    }
  }
  const expectWriter = (name: string): void => {
    const writers = writersOf(options.hosted(), name)
    if (writers.length > 1) {
      refuse(`The credential "${name}" is declared writable by ${quotedList(writers)}; one station writes a credential back.`)
    }
    if (writers.length === 1 && writers[0] !== station.stationId) {
      refuse(`The credential "${name}" is written back only by "${writers[0]}".`)
    }
    if (writers.length === 0) {
      refuse(`The credential "${name}" is read-only; a station writes it back only when it declares { name: "${name}", writable: true }.`)
    }
  }
  return {
    read: async (name) => {
      expectDeclared(name)
      const value = await backend.read(name)
      return value ?? refuse(`The credential "${name}" is not entered; enter it in Settings › Credentials.`)
    },
    write: async (name, value) => {
      expectWriter(name)
      expectDeclared(name)
      await backend.write(name, expectValue(value))
    },
  }
}

/** Settings › Credentials on this host: one row per declared name. */
export const listCredentials = async (
  backend: CredentialBackend,
  hosted: readonly StationCredentialDeclarations[],
): Promise<CredentialRow[]> => {
  const names = [...new Set(hosted.flatMap((station) => station.credentials.map((entry) => entry.name)))].sort()
  return Promise.all(names.map(async (name) => ({
    name,
    entered: (await backend.read(name)) !== undefined,
    stations: hosted
      .flatMap((station) => station.credentials
        .filter((entry) => entry.name === name)
        .map((entry) => ({ id: station.stationId, writable: entry.writable })))
      .sort((left, right) => left.id.localeCompare(right.id)),
  })))
}

/** The person enters a value for a credential a station on this host declares. */
export const enterCredential = async (
  backend: CredentialBackend,
  hosted: readonly StationCredentialDeclarations[],
  input: { readonly name: string; readonly value: unknown },
): Promise<void> => {
  const isDeclared = hosted.some((station) => station.credentials.some((entry) => entry.name === input.name))
  if (!isDeclared) refuse(`No station on this host declares the credential "${input.name}".`)
  await backend.write(input.name, expectValue(input.value))
}
