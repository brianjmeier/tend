/** A durable, owner-held admission marker written before ordinary fresh SSH
 * provisioning creates its transient authority. A later daemon distinguishes
 * interrupted fresh setup from a pre-existing legacy install by this exact
 * marker; neither is silently reclassified as the other. */

import { createHash } from "node:crypto"
import type { RemoteUserServicePlan } from "./remote-user-service"
import { isRemoteMachineId } from "./machine-id"

export type ManagedFreshIntent = Readonly<{ path: string; text: string; digest: string; bytes: number }>

export const managedFreshIntent = (input: {
  readonly service: RemoteUserServicePlan
  readonly ownerUid: string
  readonly machineId: string
  readonly generation: string
}): ManagedFreshIntent => {
  if (!/^(0|[1-9][0-9]{0,9})$/.test(input.ownerUid) ||
      !isRemoteMachineId(input.machineId) ||
      !/^[0-9a-f]{64}$/.test(input.generation)) {
    throw new Error("The managed fresh cutover intent is invalid.")
  }
  const path = `${input.service.daemon.root}/managed-fresh-cutover-v1.intent`
  const text = `managed-fresh-cutover-v1\nuid ${input.ownerUid}\nmachine ${input.machineId}\ngeneration ${input.generation}\n`
  return { path, text, digest: createHash("sha256").update(text).digest("hex"), bytes: Buffer.byteLength(text) }
}

const INTENT_COMMAND = `
set -eu
set -f
[ "$#" = 6 ]
action=$1
root=$2
path=$3
uid=$4
digest=$5
bytes=$6
[ "$path" = "$root/managed-fresh-cutover-v1.intent" ]
case "$action" in peek|read|observe|clear) ;; *) exit 1;; esac
case "$uid" in (*[!0-9]*|'') exit 1;; esac
case "$digest" in (*[!0-9a-f]*|'') exit 1;; esac
[ "\${#digest}" = 64 ]
case "$bytes" in (*[!0-9]*|'') exit 1;; esac

if [ ! -e "$path" ] && [ ! -L "$path" ]; then
  if [ "$action" = clear ]; then printf 'cleared-v1\\n'; else printf 'missing-v1\\n'; fi
  exit 0
fi
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$uid" ]
[ "$(stat -c %a "$root")" = 700 ]
[ -f "$path" ]
[ ! -L "$path" ]
[ "$(stat -c %u "$path")" = "$uid" ]
[ "$(stat -c %a "$path")" = 600 ]
[ "$(stat -c %h "$path")" = 1 ]
if [ "$action" = peek ]; then printf 'present-v1\\n'; exit 0; fi
if [ "$action" = read ]; then
  [ "$(stat -c %s "$path")" -le 512 ]
  cat -- "$path"
  exit 0
fi
[ "$(stat -c %s "$path")" = "$bytes" ]
actual=$(sha256sum "$path")
actual=\${actual%% *}
[ "$actual" = "$digest" ]
if [ "$action" = observe ]; then
  printf 'present-v1\\n'
else
  rm -- "$path"
  sync -f "$root"
  printf 'cleared-v1\\n'
fi
`

export const managedFreshIntentCommand = (
  action: "observe" | "clear",
  service: RemoteUserServicePlan,
  ownerUid: string,
  intent: ManagedFreshIntent,
): readonly string[] => [
  "/bin/sh", "-c", INTENT_COMMAND, "tend-managed-fresh-intent",
  action, service.daemon.root, intent.path, ownerUid, intent.digest, String(intent.bytes),
]

/** The standing marker's exact text, for naming the generation a pending
 * cutover was started with when it is not this build's. */
export const managedFreshIntentReadCommand = (service: RemoteUserServicePlan, ownerUid: string): readonly string[] => [
  "/bin/sh", "-c", INTENT_COMMAND, "tend-managed-fresh-intent",
  "read", service.daemon.root, `${service.daemon.root}/managed-fresh-cutover-v1.intent`, ownerUid, "0".repeat(64), "0",
]

/** The generation a standing marker names, when it is this account's and
 * this machine's marker in the exact version-one shape. */
export const managedFreshIntentGeneration = (text: string, input: {
  readonly ownerUid: string
  readonly machineId: string
}): string | undefined => {
  const match = /^managed-fresh-cutover-v1\nuid ([0-9]+)\nmachine (\S+)\ngeneration ([0-9a-f]{64})\n$/.exec(text)
  return match !== null && match[1] === input.ownerUid && match[2] === input.machineId ? match[3] : undefined
}

/** Read absence without loading artifacts; a present marker then receives
 * the exact current-generation digest check before any mutation or adoption. */
export const managedFreshIntentPresenceCommand = (service: RemoteUserServicePlan, ownerUid: string): readonly string[] => [
  "/bin/sh", "-c", INTENT_COMMAND, "tend-managed-fresh-intent",
  "peek", service.daemon.root, `${service.daemon.root}/managed-fresh-cutover-v1.intent`, ownerUid, "0".repeat(64), "0",
]
