/** Byte-exact authority contract shared by migration and service admission. */

import { dirname, join } from "node:path"

const UID_PATTERN = /^(0|[1-9][0-9]{0,9})$/
const LEGACY_STATE_PATTERN = /^\/tmp\/tend-[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const PERSISTENT_STATE_PATTERN =
  /^\/(?:[A-Za-z0-9_][A-Za-z0-9._-]{0,63}\/){1,16}[.]local\/share\/dev[.]michiadas[.]tend\/state$/
const TOKEN_PATTERN = /^[0-9a-f]{32}$/

export const REMOTE_STATE_MIGRATION_MANIFEST =
  ".tend-state-migration-v1.json"

const refused = (): never => {
  throw new Error("The remote state migration was refused.")
}

export const isRemoteStateMigrationUid = (uid: string): boolean =>
  UID_PATTERN.test(uid)

export const isRemoteStateMigrationToken = (token: string): boolean =>
  TOKEN_PATTERN.test(token)

export const isPersistentRemoteStateDirectory = (path: string): boolean =>
  PERSISTENT_STATE_PATTERN.test(path)

export const isValidLegacyRemoteStateDirectory = (input: {
  remoteUid: string
  legacyStateDirectory: string
  boundedLegacyRootOverride?: string
}): boolean =>
  input.legacyStateDirectory === `/tmp/tend-daemon-${input.remoteUid}` ||
  (input.boundedLegacyRootOverride === input.legacyStateDirectory &&
    LEGACY_STATE_PATTERN.test(input.boundedLegacyRootOverride))

export type RemoteStateMigrationMarker = Readonly<{
  path: string
  text: string
}>

export const remoteStateMigrationMarkerV1 = (input: {
  readonly remoteUid: string
  readonly legacyStateDirectory: string
  readonly persistentStateDirectory: string
  /** Bounded `/tmp/tend-*` smoke/test layout; production omits it. */
  readonly boundedLegacyRootOverride?: string
}): RemoteStateMigrationMarker => {
  if (
    !isRemoteStateMigrationUid(input.remoteUid) ||
    !isValidLegacyRemoteStateDirectory(input) ||
    !isPersistentRemoteStateDirectory(input.persistentStateDirectory)
  ) {
    refused()
  }
  return {
    path: join(
      input.persistentStateDirectory,
      REMOTE_STATE_MIGRATION_MANIFEST,
    ),
    text: `${JSON.stringify(
      {
        version: 1,
        uid: input.remoteUid,
        source: input.legacyStateDirectory,
        state: input.persistentStateDirectory,
      },
      null,
      2,
    )}\n`,
  }
}

export type RemoteStateMigrationReceipt = Readonly<{
  path: string
  text: string
}>

export const remoteStateMigrationReceiptV1 = (input: {
  readonly remoteUid: string
  readonly persistentStateDirectory: string
}): RemoteStateMigrationReceipt => {
  if (
    !isRemoteStateMigrationUid(input.remoteUid) ||
    !isPersistentRemoteStateDirectory(input.persistentStateDirectory)
  ) {
    refused()
  }
  return {
    path: join(
      dirname(input.persistentStateDirectory),
      "state-migration-v1.receipt",
    ),
    text:
      `tend-remote-state-migration-v1\n` +
      `uid ${input.remoteUid}\n` +
      `state ${input.persistentStateDirectory}\n`,
  }
}
