/** Read-only classification of the remote state source of truth. */

import { createHash } from "node:crypto"
import { dirname } from "node:path"

import {
  remoteStateMigrationMarkerV1,
  remoteStateMigrationReceiptV1,
} from "./remote-state-migration-contract"

export type RemoteStateAuthorityProbe = "fresh" | "legacy" | "persistent"

const OBSERVE_REMOTE_STATE_AUTHORITY = `
set -eu
set -f
[ "$#" = 8 ]
root=$1
state=$2
marker=$3
receipt=$4
legacy=$5
expected_uid=$6
marker_digest=$7
marker_bytes=$8
[ "$state" = "$root/state" ]
[ "$marker" = "$state/.tend-state-migration-v1.json" ]
[ "$receipt" = "$root/state-migration-v1.receipt" ]
case "$expected_uid" in (*[!0-9]*|'') exit 1;; esac
case "$marker_digest" in (*[!0-9a-f]*|'') exit 1;; esac
[ "\${#marker_digest}" = 64 ]
case "$marker_bytes" in (*[!0-9]*|'') exit 1;; esac

missing() {
  [ ! -e "$1" ] && [ ! -L "$1" ]
}

private_directory_is_exact() {
  [ -d "$1" ] || return 1
  [ ! -L "$1" ] || return 1
  [ "$(stat -c %u "$1")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$1")" = 700 ] || return 1
}

marker_is_exact() {
  [ -f "$marker" ] || return 1
  [ ! -L "$marker" ] || return 1
  [ "$(stat -c %u "$marker")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$marker")" = 600 ] || return 1
  [ "$(stat -c %h "$marker")" = 1 ] || return 1
  [ "$(stat -c %s "$marker")" = "$marker_bytes" ] || return 1
  actual=$(sha256sum "$marker") || return 1
  actual=\${actual%% *}
  [ "$actual" = "$marker_digest" ] || return 1
}

legacy_or_fresh() {
  if missing "$legacy"; then
    printf 'fresh-v1\n'
    return
  fi
  private_directory_is_exact "$legacy"
  printf 'legacy-v1\n'
}

if missing "$root"; then
  legacy_or_fresh
  exit 0
fi
private_directory_is_exact "$root"
if missing "$state"; then
  missing "$receipt"
  legacy_or_fresh
  exit 0
fi
private_directory_is_exact "$state"
marker_is_exact
printf 'persistent-v1\n'
`

export const remoteStateAuthorityProbeCommand = (input: {
  readonly remoteUid: string
  readonly legacyStateDirectory: string
  readonly persistentStateDirectory: string
  readonly boundedLegacyRootOverride?: string
}): readonly string[] => {
  const marker = remoteStateMigrationMarkerV1(input)
  const receipt = remoteStateMigrationReceiptV1(input)
  const markerDigest = createHash("sha256").update(marker.text).digest("hex")
  return [
    "/bin/sh",
    "-c",
    OBSERVE_REMOTE_STATE_AUTHORITY,
    "tend-remote-state-authority",
    dirname(input.persistentStateDirectory),
    input.persistentStateDirectory,
    marker.path,
    receipt.path,
    input.legacyStateDirectory,
    input.remoteUid,
    markerDigest,
    String(Buffer.byteLength(marker.text)),
  ]
}

export const decodeRemoteStateAuthorityProbe = (
  exitCode: number,
  stdout: string,
): RemoteStateAuthorityProbe | undefined => {
  if (exitCode !== 0) return undefined
  if (stdout === "fresh-v1\n") return "fresh"
  if (stdout === "legacy-v1\n") return "legacy"
  if (stdout === "persistent-v1\n") return "persistent"
  return undefined
}
