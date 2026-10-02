/** Internal packaged command for the locked remote-state cutover. */

import {
  migrateRemoteStateV1,
  RemoteStateMigrationFailure,
  remoteStateMigrationReceiptV1,
} from "./remote-state-migration"

import {
  REMOTE_STATE_MIGRATION_CONFLICT_EXIT,
  REMOTE_STATE_MIGRATION_LEGACY_EXIT,
  REMOTE_STATE_MIGRATION_PERSISTENT_EXIT,
} from "./remote-state-migration-mode"
export {
  REMOTE_STATE_MIGRATION_CONFLICT_EXIT,
  REMOTE_STATE_MIGRATION_LEGACY_EXIT,
  REMOTE_STATE_MIGRATION_MODE_FLAG,
  REMOTE_STATE_MIGRATION_PERSISTENT_EXIT,
} from "./remote-state-migration-mode"

const exitFor = (
  authority: RemoteStateMigrationFailure["authority"],
): number => {
  if (authority === "legacy") return REMOTE_STATE_MIGRATION_LEGACY_EXIT
  if (authority === "persistent") return REMOTE_STATE_MIGRATION_PERSISTENT_EXIT
  return REMOTE_STATE_MIGRATION_CONFLICT_EXIT
}

export const runRemoteStateMigrationV1 = async (
  argv: readonly string[],
): Promise<number> => {
  const [remoteUid, legacyStateDirectory, persistentStateDirectory, stageToken] =
    argv
  const boundedLegacyRootOverride = argv[4]
  if (
    (argv.length !== 4 && argv.length !== 5) ||
    remoteUid === undefined ||
    legacyStateDirectory === undefined ||
    persistentStateDirectory === undefined ||
    stageToken === undefined
  ) {
    process.stderr.write("tend-remote-state-migration-v1 conflict\n")
    return REMOTE_STATE_MIGRATION_CONFLICT_EXIT
  }

  try {
    const migrationReceipt = remoteStateMigrationReceiptV1({
      remoteUid,
      persistentStateDirectory,
    })
    const result = await migrateRemoteStateV1({
      remoteUid,
      legacyStateDirectory,
      persistentStateDirectory,
      migrationReceipt,
      stageToken,
      now: Date.now(),
      ...(boundedLegacyRootOverride === undefined
        ? {}
        : { boundedLegacyRootOverride }),
    })
    process.stdout.write(`tend-remote-state-migration-v1 ${result.kind}\n`)
    return 0
  } catch (error) {
    const authority =
      error instanceof RemoteStateMigrationFailure
        ? error.authority
        : "conflict"
    process.stderr.write(`tend-remote-state-migration-v1 ${authority}\n`)
    return exitFor(authority)
  }
}
