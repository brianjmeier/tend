/**
 * The packaged remote-state migration's command line: its mode flag and
 * exit codes, on a leaf. The sidecar entry reads the flag to route every
 * launch — a discovery worker child included — so it must not cost the
 * migration's own graph to read. Imports nothing.
 */

export const REMOTE_STATE_MIGRATION_MODE_FLAG =
  "--tend-remote-state-migration-v1"
export const REMOTE_STATE_MIGRATION_LEGACY_EXIT = 20
export const REMOTE_STATE_MIGRATION_PERSISTENT_EXIT = 21
export const REMOTE_STATE_MIGRATION_CONFLICT_EXIT = 22
