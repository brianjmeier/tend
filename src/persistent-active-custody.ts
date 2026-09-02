/** Exact post-recovery custody for a persistent active-generation cutover. */

import { LINUX_DAEMON_BUNDLE_MAX_BYTES } from "./artifact-generation"
import type { SshCommandResult } from "./machine-ssh"
import type { RemoteDaemonPlan } from "./remote-daemon-plan"
import {
  EXACT_GENERATION_IDENTITY,
  type ActiveGenerationIdentity,
} from "./provision-activation-filesystem"

export type PersistentActiveCustody = Readonly<{
  activeIdentity: ActiveGenerationIdentity
  previous?: Readonly<{
    path: string
    identity: ActiveGenerationIdentity
  }>
}>

export const INSPECT_PERSISTENT_ACTIVE_CUSTODY = `
set -eu
set -f
[ "$#" = 2 ]
root=$1
expected_uid=$2
active="$root/active"
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]

${EXACT_GENERATION_IDENTITY}

active_identity=$(generation_identity "$active")
incoming_count=$(find "$root" -mindepth 1 -maxdepth 1 -name 'active.incoming-*' -printf x | wc -c)
[ "$incoming_count" = 0 ]
previous_names=$(find "$root" -mindepth 1 -maxdepth 1 -name 'active.previous-*' -printf '%f\n' | sort)
previous_count=$(printf '%s\n' "$previous_names" | sed '/^$/d' | wc -l)
[ "$previous_count" -le 1 ]

set -- $active_identity
printf 'persistent-active-custody-v1\nactive-runtime %s %s\nactive-daemon %s %s\n' "$1" "$2" "$3" "$4"
if [ "$previous_count" = 0 ]; then
  printf 'previous none\n'
  exit 0
fi
previous_name=$previous_names
printf '%s\n' "$previous_name" | grep -Eq '^active[.]previous-[0-9a-f]{16}$'
previous_identity=$(generation_identity "$root/$previous_name")
set -- $previous_identity
printf 'previous %s\nprevious-runtime %s %s\nprevious-daemon %s %s\n' "$previous_name" "$1" "$2" "$3" "$4"
`

const IDENTITY = "([0-9a-f]{64}) ([1-9][0-9]{0,8})"
const BUNDLE_IDENTITY = "([0-9a-f]{64}) ([1-9][0-9]{0,6})"
const CLEAN = new RegExp(
  `^persistent-active-custody-v1\\nactive-runtime ${IDENTITY}\\nactive-daemon ${BUNDLE_IDENTITY}\\nprevious none\\n$`,
)
const PREVIOUS = new RegExp(
  `^persistent-active-custody-v1\\nactive-runtime ${IDENTITY}\\nactive-daemon ${BUNDLE_IDENTITY}\\nprevious (active\\.previous-[0-9a-f]{16})\\nprevious-runtime ${IDENTITY}\\nprevious-daemon ${BUNDLE_IDENTITY}\\n$`,
)

const identity = (match: RegExpExecArray, offset: number): ActiveGenerationIdentity | undefined => {
  const runtimeBytes = Number(match[offset + 1])
  const bundleBytes = Number(match[offset + 3])
  const runtimeDigest = match[offset]
  const bundleDigest = match[offset + 2]
  if (
    runtimeDigest === undefined ||
    bundleDigest === undefined ||
    runtimeBytes > 268_435_456 ||
    bundleBytes > LINUX_DAEMON_BUNDLE_MAX_BYTES
  ) return undefined
  return { runtimeDigest, runtimeBytes, bundleDigest, bundleBytes }
}

export const decodePersistentActiveCustody = (
  root: string,
  result: Readonly<{ exitCode: number; stdout: string }>,
): PersistentActiveCustody | undefined => {
  if (result.exitCode !== 0) return undefined
  const clean = CLEAN.exec(result.stdout)
  if (clean !== null) {
    const activeIdentity = identity(clean, 1)
    return activeIdentity === undefined ? undefined : { activeIdentity }
  }
  const previous = PREVIOUS.exec(result.stdout)
  if (previous === null) return undefined
  const activeIdentity = identity(previous, 1)
  const previousIdentity = identity(previous, 6)
  const previousName = previous[5]
  if (
    activeIdentity === undefined ||
    previousIdentity === undefined ||
    previousName === undefined
  ) return undefined
  return {
    activeIdentity,
    previous: { path: `${root}/${previousName}`, identity: previousIdentity },
  }
}

export const observePersistentActiveCustody = async (
  plan: RemoteDaemonPlan,
  ownerUid: string,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<PersistentActiveCustody> => {
  const result = await runRemote([
    "/bin/sh",
    "-c",
    INSPECT_PERSISTENT_ACTIVE_CUSTODY,
    "tend-persistent-active-custody",
    plan.root,
    ownerUid,
  ])
  const custody = decodePersistentActiveCustody(plan.root, result)
  if (custody === undefined) {
    throw new Error("The persistent active-generation custody was refused.")
  }
  return custody
}
