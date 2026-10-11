
import { deriveArtifactGeneration, LINUX_DAEMON_BUNDLE_MAX_BYTES } from "./artifact-generation"
import type { SshCommandResult } from "./machine-ssh"
import type { RemoteDaemonPlan } from "./remote-daemon-plan"
import {
  EXACT_GENERATION_IDENTITY,
  sameActiveGenerationIdentity,
  type ActiveGenerationIdentity,
} from "./provision-activation-filesystem"

export type PersistentActiveCustody = Readonly<{
  activeIdentity: ActiveGenerationIdentity
  startIntent?: PersistentStartIntent
  previous?: Readonly<{
    path: string
    identity: ActiveGenerationIdentity
  }>
}>

export type StartIntentUnit =
  | Readonly<{ kind: "unchanged" }>
  | Readonly<{ kind: "moving"; fromDigest: string; toDigest: string }>

export type PersistentStartIntent = Readonly<{
  buildId: string
  generation: string
  candidateIdentity: ActiveGenerationIdentity
  previous: Readonly<{ path: string; identity: ActiveGenerationIdentity }>
  unit: StartIntentUnit
  line: string
}>

const unitFields = (unit: StartIntentUnit): readonly string[] =>
  unit.kind === "moving" ? [unit.fromDigest, unit.toDigest] : []

export const persistentStartIntentLine = (intent: Omit<PersistentStartIntent, "line">): string => {
  const candidate = intent.candidateIdentity
  const previous = intent.previous.identity
  const previousName = intent.previous.path.slice(intent.previous.path.lastIndexOf("/") + 1)
  return [
    intent.unit.kind === "moving" ? "v2" : "v1",
    intent.buildId,
    intent.generation,
    candidate.runtimeDigest,
    candidate.runtimeBytes,
    candidate.bundleDigest,
    candidate.bundleBytes,
    previousName,
    previous.runtimeDigest,
    previous.runtimeBytes,
    previous.bundleDigest,
    previous.bundleBytes,
    ...unitFields(intent.unit),
  ].join(" ")
}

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
intent="$root/active.start-intent"
if [ -e "$intent" ] || [ -L "$intent" ]; then
  [ -f "$intent" ]
  [ ! -L "$intent" ]
  [ "$(stat -c %u "$intent")" = "$expected_uid" ]
  [ "$(stat -c %a "$intent")" = 600 ]
  [ "$(stat -c %s "$intent")" -gt 0 ]
  [ "$(stat -c %s "$intent")" -le 1024 ]
  [ "$(stat -c %h "$intent")" = 1 ]
  [ "$(wc -l < "$intent")" = 1 ]
  start_intent=$(cat "$intent")
else
  start_intent=none
fi

set -- $active_identity
printf 'persistent-active-custody-v1\nactive-runtime %s %s\nactive-daemon %s %s\nstart-intent %s\n' "$1" "$2" "$3" "$4" "$start_intent"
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
const BUNDLE_IDENTITY = "([0-9a-f]{64}) ([1-9][0-9]{0,7})"
const CLEAN = new RegExp(
  `^persistent-active-custody-v1\\nactive-runtime ${IDENTITY}\\nactive-daemon ${BUNDLE_IDENTITY}\\nstart-intent ([^\\n]{1,1024})\\nprevious none\\n$`,
)
const PREVIOUS = new RegExp(
  `^persistent-active-custody-v1\\nactive-runtime ${IDENTITY}\\nactive-daemon ${BUNDLE_IDENTITY}\\nstart-intent ([^\\n]{1,1024})\\nprevious (active\\.previous-[0-9a-f]{16})\\nprevious-runtime ${IDENTITY}\\nprevious-daemon ${BUNDLE_IDENTITY}\\n$`,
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

const START_INTENT = new RegExp(
  `^(?:v1|v2) ([A-Za-z0-9][A-Za-z0-9._+-]{0,63}) ([0-9a-f]{64}) ${IDENTITY} ${BUNDLE_IDENTITY} (active\\.previous-[0-9a-f]{16}) ${IDENTITY} ${BUNDLE_IDENTITY}(?: ([0-9a-f]{64}) ([0-9a-f]{64}))?$`,
)

const decodeStartIntentUnit = (
  version: string,
  fromDigest: string | undefined,
  toDigest: string | undefined,
): StartIntentUnit | undefined => {
  if (version === "v1" && fromDigest === undefined) return { kind: "unchanged" }
  if (version !== "v2" || fromDigest === undefined || toDigest === undefined || fromDigest === toDigest) {
    return undefined
  }
  return { kind: "moving", fromDigest, toDigest }
}

const decodeStartIntent = (
  root: string,
  line: string | undefined,
): PersistentStartIntent | undefined | false => {
  if (line === "none") return undefined
  if (line === undefined) return false
  const match = START_INTENT.exec(line)
  if (match === null) return false
  const candidateIdentity = identity(match, 3)
  const previousIdentity = identity(match, 8)
  const buildId = match[1]
  const generation = match[2]
  const previousName = match[7]
  const unit = decodeStartIntentUnit(line.slice(0, 2), match[12], match[13])
  if (
    unit === undefined ||
    candidateIdentity === undefined ||
    previousIdentity === undefined ||
    buildId === undefined ||
    generation === undefined ||
    previousName === undefined ||
    deriveArtifactGeneration(
      candidateIdentity.runtimeDigest,
      candidateIdentity.bundleDigest,
    ) !== generation
  ) return false
  return {
    buildId,
    generation,
    candidateIdentity,
    previous: { path: `${root}/${previousName}`, identity: previousIdentity },
    unit,
    line,
  }
}

export const decodePersistentActiveCustody = (
  root: string,
  result: Readonly<{ exitCode: number; stdout: string }>,
): PersistentActiveCustody | undefined => {
  if (result.exitCode !== 0) return undefined
  const clean = CLEAN.exec(result.stdout)
  if (clean !== null) {
    const activeIdentity = identity(clean, 1)
    const startIntent = decodeStartIntent(root, clean[5])
    if (
      activeIdentity === undefined ||
      startIntent === false ||
      (startIntent !== undefined &&
        !sameActiveGenerationIdentity(activeIdentity, startIntent.candidateIdentity))
    ) return undefined
    return startIntent === undefined ? { activeIdentity } : { activeIdentity, startIntent }
  }
  const previous = PREVIOUS.exec(result.stdout)
  if (previous === null) return undefined
  const activeIdentity = identity(previous, 1)
  const previousIdentity = identity(previous, 7)
  const previousName = previous[6]
  const startIntent = decodeStartIntent(root, previous[5])
  if (
    activeIdentity === undefined ||
    previousIdentity === undefined ||
    previousName === undefined ||
    startIntent === false ||
    (startIntent !== undefined &&
      (!sameActiveGenerationIdentity(activeIdentity, startIntent.candidateIdentity) ||
        startIntent.previous.path !== `${root}/${previousName}` ||
        !sameActiveGenerationIdentity(startIntent.previous.identity, previousIdentity)))
  ) return undefined
  return {
    activeIdentity,
    ...(startIntent === undefined ? {} : { startIntent }),
    previous: { path: `${root}/${previousName}`, identity: previousIdentity },
  }
}

export type PreviousBuild =
  | Readonly<{ kind: "recorded"; buildId: string }>
  | Readonly<{ kind: "unrecorded" }>

const RECORDED_PREVIOUS_BUILD = /^previous-build ([A-Za-z0-9][A-Za-z0-9._+-]{0,63})\n$/
const UNRECORDED_PREVIOUS_BUILD = "previous-build none\n"

export const decodePreviousBuild = (
  stdout: string,
): PreviousBuild | undefined => {
  if (stdout === UNRECORDED_PREVIOUS_BUILD) return { kind: "unrecorded" }
  const match = RECORDED_PREVIOUS_BUILD.exec(stdout)
  if (match === null) return undefined
  const buildId = match[1]
  return buildId === undefined ? undefined : { kind: "recorded", buildId }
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

export const MARK_PERSISTENT_CANDIDATE_START = `
set -eu
[ "$#" = 4 ]
root=$1
expected_uid=$2
previous=$3
line=$4
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
case "$previous" in "$root"/active.previous-*) ;; *) exit 1 ;; esac
printf '%s\\n' "\${previous##*/}" | grep -Eq '^active[.]previous-[0-9a-f]{16}$'
set -f
set -- $line
case "$1:$#" in
  v1:12) ;;
  v2:14)
    printf '%s\\n' "\${13}" | grep -Eq '^[0-9a-f]{64}$'
    printf '%s\\n' "\${14}" | grep -Eq '^[0-9a-f]{64}$'
    [ "\${13}" != "\${14}" ] ;;
  *) exit 1 ;;
esac
printf '%s\\n' "$2" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$'
printf '%s\\n' "$3" | grep -Eq '^[0-9a-f]{64}$'
[ "$8" = "\${previous##*/}" ]
${EXACT_GENERATION_IDENTITY}
[ "$(generation_identity "$root/active")" = "$4 $5 $6 $7" ]
[ "$(generation_identity "$previous")" = "$9 \${10} \${11} \${12}" ]
intent="$root/active.start-intent"
[ ! -e "$intent" ]
[ ! -L "$intent" ]
umask 077
set -C
printf '%s\\n' "$line" > "$intent"
sync -f "$intent"
sync -f "$root"
printf 'start-intent-v1\\n'
`

export const CLEAR_PERSISTENT_CANDIDATE_START = `
set -eu
[ "$#" = 3 ]
root=$1
expected_uid=$2
line=$3
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
intent="$root/active.start-intent"
[ -f "$intent" ]
[ ! -L "$intent" ]
[ "$(stat -c %u "$intent")" = "$expected_uid" ]
[ "$(stat -c %a "$intent")" = 600 ]
[ "$(stat -c %s "$intent")" -gt 0 ]
[ "$(stat -c %s "$intent")" -le 1024 ]
[ "$(stat -c %h "$intent")" = 1 ]
[ "$(wc -l < "$intent")" = 1 ]
[ "$(cat "$intent")" = "$line" ]
set -f
set -- $line
case "$1:$#" in
  v1:12|v2:14) ;;
  *) exit 1 ;;
esac
${EXACT_GENERATION_IDENTITY}
[ "$(generation_identity "$root/active")" = "$4 $5 $6 $7" ]
if find "$root" -mindepth 1 -maxdepth 1 -name 'active.previous-*' -print | grep -q .; then exit 1; fi
rm -- "$intent"
sync -f "$root"
printf 'start-intent-cleared-v1\\n'
`

export const WRITE_PREVIOUS_BUILD = `
set -eu
[ "$#" = 4 ]
root=$1
expected_uid=$2
previous=$3
build=$4
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
case "$previous" in "$root"/active.previous-*) ;; *) exit 1 ;; esac
name=\${previous##*/}
printf '%s\\n' "$name" | grep -Eq '^active[.]previous-[0-9a-f]{16}$'
printf '%s\\n' "$build" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$'
target="$root/previous-build-\${name#active.previous-}"
[ ! -e "$target" ]
[ ! -L "$target" ]
umask 077
set -C
printf '%s\\n' "$build" > "$target"
sync -f "$target"
sync -f "$root"
printf 'previous-build-written-v1\\n'
`

export const PREVIOUS_BUILD_RECORD_CHECKS = `
previous_build_record() {
  record_root=$1
  record_uid=$2
  record_name=$3
  case "$record_name" in active.previous-*) ;; *) return 1 ;; esac
  printf '%s\\n' "$record_name" | grep -Eq '^active[.]previous-[0-9a-f]{16}$' || return 1
  record_target="$record_root/previous-build-\${record_name#active.previous-}"
  if [ ! -e "$record_target" ] && [ ! -L "$record_target" ]; then
    printf 'previous-build none\\n'
    return 0
  fi
  [ -f "$record_target" ] || return 1
  [ ! -L "$record_target" ] || return 1
  [ "$(stat -c %u "$record_target")" = "$record_uid" ] || return 1
  [ "$(stat -c %a "$record_target")" = 600 ] || return 1
  [ "$(stat -c %h "$record_target")" = 1 ] || return 1
  [ "$(wc -l < "$record_target")" = 1 ] || return 1
  recorded=$(cat "$record_target") || return 1
  printf '%s\\n' "$recorded" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$' || return 1
  printf 'previous-build %s\\n' "$recorded"
}
`

export const READ_PREVIOUS_BUILD = `
set -eu
[ "$#" = 3 ]
root=$1
expected_uid=$2
previous=$3
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
case "$previous" in "$root"/active.previous-*) ;; *) exit 1 ;; esac
name=\${previous##*/}
${PREVIOUS_BUILD_RECORD_CHECKS}
previous_build_record "$root" "$expected_uid" "$name"
`

export const CLEAR_PREVIOUS_BUILD = `
set -eu
[ "$#" = 3 ]
root=$1
expected_uid=$2
previous=$3
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
case "$previous" in "$root"/active.previous-*) ;; *) exit 1 ;; esac
name=\${previous##*/}
printf '%s\\n' "$name" | grep -Eq '^active[.]previous-[0-9a-f]{16}$'
target="$root/previous-build-\${name#active.previous-}"
if [ ! -e "$target" ] && [ ! -L "$target" ]; then
  printf 'previous-build-cleared-v1\\n'
  exit 0
fi
[ -f "$target" ]
[ ! -L "$target" ]
[ "$(stat -c %u "$target")" = "$expected_uid" ]
[ "$(stat -c %a "$target")" = 600 ]
[ "$(stat -c %h "$target")" = 1 ]
rm -- "$target"
sync -f "$root"
printf 'previous-build-cleared-v1\\n'
`

export const CLEAR_ORPHAN_PREVIOUS_BUILDS = `
set -eu
[ "$#" = 2 ]
root=$1
expected_uid=$2
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
${PREVIOUS_BUILD_RECORD_CHECKS}
records=$(find "$root" -mindepth 1 -maxdepth 1 -name 'previous-build-*' -printf '%f\\n') || exit 1
records=$(printf '%s\\n' "$records" | sort) || exit 1
orphan_names=''
while IFS= read -r name; do
  case "$name" in
    '') ;;
    *)
      printf '%s\\n' "$name" | grep -Eq '^previous-build-[0-9a-f]{16}$' || exit 1
      suffix=\${name#previous-build-}
      if [ ! -e "$root/active.previous-$suffix" ] && [ ! -L "$root/active.previous-$suffix" ]; then
        previous_build_record "$root" "$expected_uid" "active.previous-$suffix" > /dev/null || exit 1
        orphan_names="$orphan_names
$name"
      fi ;;
  esac
done <<TEND_ORPHAN_PREVIOUS_BUILDS
$records
TEND_ORPHAN_PREVIOUS_BUILDS
for orphan_name in $orphan_names; do
  rm -- "$root/$orphan_name"
done
sync -f "$root"
printf 'previous-build-orphans-cleared-v1\\n'
`
