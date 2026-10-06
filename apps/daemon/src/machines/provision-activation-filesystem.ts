
import type { SshCommandResult } from "./machine-ssh"
import { LINUX_DAEMON_BUNDLE_MAX_BYTES, LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES } from "./artifact-generation"

export type ActiveGenerationIdentity = Readonly<{
  runtimeDigest: string
  runtimeBytes: number
  bundleDigest: string
  bundleBytes: number
}>

export const sameActiveGenerationIdentity = (
  left: ActiveGenerationIdentity,
  right: ActiveGenerationIdentity,
): boolean =>
  left.runtimeDigest === right.runtimeDigest &&
  left.runtimeBytes === right.runtimeBytes &&
  left.bundleDigest === right.bundleDigest &&
  left.bundleBytes === right.bundleBytes

const ACTIVE_GENERATION_IDENTITY =
  /^active-generation-v1\nruntime ([0-9a-f]{64}) ([1-9][0-9]{0,8})\ndaemon ([0-9a-f]{64}) ([1-9][0-9]{0,6})\n$/

export const decodeActiveGenerationIdentity = (
  result: Readonly<{ exitCode: number; stdout: string }>,
): ActiveGenerationIdentity | undefined => {
  if (result.exitCode !== 0) return undefined
  const match = ACTIVE_GENERATION_IDENTITY.exec(result.stdout)
  if (match === null) return undefined
  const runtimeBytes = Number(match[2])
  const bundleBytes = Number(match[4])
  if (
    runtimeBytes > 268_435_456 ||
    bundleBytes > LINUX_DAEMON_BUNDLE_MAX_BYTES ||
    match[1] === undefined ||
    match[3] === undefined
  ) {
    return undefined
  }
  return {
    runtimeDigest: match[1],
    runtimeBytes,
    bundleDigest: match[3],
    bundleBytes,
  }
}

const GENERATION_AUXILIARY_IDENTITY = `
phone_probe_identity() {
  auxiliary_directory=$1
  auxiliary="$auxiliary_directory/phone-probe.mjs"
  if [ -e "$auxiliary" ] || [ -L "$auxiliary" ]; then
    [ -f "$auxiliary" ] || return 1
    [ ! -L "$auxiliary" ] || return 1
    [ "$(stat -c %u "$auxiliary")" = "$expected_uid" ] || return 1
    [ "$(stat -c %a "$auxiliary")" = 600 ] || return 1
    [ "$(stat -c %h "$auxiliary")" = 1 ] || return 1
    auxiliary_bytes=$(stat -c %s "$auxiliary") || return 1
    [ "$auxiliary_bytes" -gt 0 ] || return 1
    [ "$auxiliary_bytes" -le ${LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES} ] || return 1
    stat -c '%d %i %u %a %h %s %y %z' "$auxiliary" || return 1
  else
    printf 'none\\n'
  fi
}
generation_auxiliary_identity() {
  auxiliary_entries=$(find "$1" -mindepth 1 -maxdepth 1 -printf x) || return $?
  auxiliary_proof=$(phone_probe_identity "$1") || return 1
  if [ "$auxiliary_proof" = none ]; then
    [ "\${#auxiliary_entries}" = 3 ] || return 1
  else
    [ "\${#auxiliary_entries}" = 4 ] || return 1
  fi
  printf '%s\\n' "$auxiliary_proof"
}
`

export const EXACT_GENERATION_IDENTITY = `
${GENERATION_AUXILIARY_IDENTITY}
generation_identity() {
generation=$1
[ -d "$generation" ]
[ ! -L "$generation" ]
[ "$(stat -c %u "$generation")" = "$expected_uid" ]
[ "$(stat -c %a "$generation")" = 700 ]
auxiliary_identity=$(generation_auxiliary_identity "$generation") || return $?
for name in runtime daemon.mjs manifest; do
  path="$generation/$name"
  [ -f "$path" ]
  [ ! -L "$path" ]
  [ "$(stat -c %u "$path")" = "$expected_uid" ]
done
[ "$(stat -c %a "$generation/runtime")" = 700 ]
runtime_bytes=$(stat -c %s "$generation/runtime")
[ "$runtime_bytes" -gt 0 ]
[ "$runtime_bytes" -le 268435456 ]
[ "$(stat -c %a "$generation/daemon.mjs")" = 600 ]
bundle_bytes=$(stat -c %s "$generation/daemon.mjs")
[ "$bundle_bytes" -gt 0 ]
[ "$bundle_bytes" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ]
[ "$(stat -c %a "$generation/manifest")" = 600 ]
[ "$(stat -c %s "$generation/manifest")" = 145 ]
[ "$(stat -c %h "$generation/manifest")" = 1 ]
[ "$(wc -l < "$generation/manifest")" = 2 ]
runtime_digest=$(sed -n 's/^runtime \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$generation/manifest")
bundle_digest=$(sed -n 's/^daemon \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$generation/manifest")
[ -n "$runtime_digest" ]
[ -n "$bundle_digest" ]
actual=$(sha256sum "$generation/runtime"); actual=\${actual%% *}
[ "$actual" = "$runtime_digest" ]
actual=$(sha256sum "$generation/daemon.mjs"); actual=\${actual%% *}
[ "$actual" = "$bundle_digest" ]
[ "$(cat "$generation/manifest")" = "runtime $runtime_digest\ndaemon $bundle_digest" ]
[ "$auxiliary_identity" = "$(generation_auxiliary_identity "$generation")" ] || return 1
printf '%s %s %s %s\n' "$runtime_digest" "$runtime_bytes" "$bundle_digest" "$bundle_bytes"
}
`

export const READ_ACTIVE_GENERATION_IDENTITY = `
set -eu
set -f
[ "$#" = 2 ]
active=$1
expected_uid=$2
root=$(dirname "$active")
[ "$active" = "$root/active" ]
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
${EXACT_GENERATION_IDENTITY}
identity=$(generation_identity "$active")
set -- $identity
printf 'active-generation-v1\nruntime %s %s\ndaemon %s %s\n' \
  "$1" "$2" "$3" "$4"
`

export class ActiveGenerationIdentityFailure extends Error {
  readonly name = "ActiveGenerationIdentityFailure"

  constructor() {
    super("The remote active generation identity was refused.")
  }
}

export const proveActiveGenerationIdentity = async (
  input: Readonly<{
    activeDirectory: string
    ownerUid: string
    expected: ActiveGenerationIdentity
  }>,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<ActiveGenerationIdentity> => {
  const result = await runRemote([
    "/bin/sh",
    "-c",
    READ_ACTIVE_GENERATION_IDENTITY,
    "tend-active-generation-proof",
    input.activeDirectory,
    input.ownerUid,
  ])
  const identity = decodeActiveGenerationIdentity(result)
  if (
    identity === undefined ||
    identity.runtimeDigest !== input.expected.runtimeDigest ||
    identity.runtimeBytes !== input.expected.runtimeBytes ||
    identity.bundleDigest !== input.expected.bundleDigest ||
    identity.bundleBytes !== input.expected.bundleBytes
  ) {
    throw new ActiveGenerationIdentityFailure()
  }
  return identity
}

export const PREPARE_ACTIVE_GENERATION = `
set -eu
umask 077
[ -f "$1" ]
[ ! -L "$1" ]
[ "$(stat -c %u "$1")" = "$4" ]
[ -f "$2" ]
[ ! -L "$2" ]
[ "$(stat -c %u "$2")" = "$4" ]
[ ! -e "$3" ]
[ ! -L "$3" ]
mkdir "$3"
chmod 700 "$3"
ln "$1" "$3/runtime"
ln "$2" "$3/daemon.mjs"
sync -f "$3"
`

export const WRITE_ACTIVE_MANIFEST_TEMP = `
set -eu
set -C
stage=$1
expected_uid=$2
[ -d "$stage" ]
[ ! -L "$stage" ]
[ "$(stat -c %u "$stage")" = "$expected_uid" ]
[ "$(stat -c %a "$stage")" = 700 ]
[ ! -e "$stage/manifest.incoming" ]
[ ! -L "$stage/manifest.incoming" ]
printf 'runtime %s\ndaemon %s\n' "$3" "$4" > "$stage/manifest.incoming"
chmod 600 "$stage/manifest.incoming"
sync -f "$stage/manifest.incoming"
`

export const PUBLISH_ACTIVE_MANIFEST = `
set -eu
stage=$1
expected_uid=$2
[ -d "$stage" ]
[ ! -L "$stage" ]
[ "$(stat -c %u "$stage")" = "$expected_uid" ]
[ -f "$stage/manifest.incoming" ]
[ ! -L "$stage/manifest.incoming" ]
[ "$(stat -c %u "$stage/manifest.incoming")" = "$expected_uid" ]
[ ! -e "$stage/manifest" ]
[ ! -L "$stage/manifest" ]
mv -T -- "$stage/manifest.incoming" "$stage/manifest"
sync -f "$stage"
`

export const MOVE_ACTIVE_TO_PREVIOUS = `
set -eu
active=$1
previous=$2
expected_uid=$3
${GENERATION_AUXILIARY_IDENTITY}
[ ! -e "$previous" ]
[ ! -L "$previous" ]
if [ -e "$active" ] || [ -L "$active" ]; then
  [ -d "$active" ]
  [ ! -L "$active" ]
  [ "$(stat -c %u "$active")" = "$expected_uid" ]
  auxiliary_identity=$(generation_auxiliary_identity "$active")
  for name in runtime daemon.mjs manifest; do
    [ -f "$active/$name" ]
    [ ! -L "$active/$name" ]
    [ "$(stat -c %u "$active/$name")" = "$expected_uid" ]
  done
  [ "$auxiliary_identity" = "$(generation_auxiliary_identity "$active")" ]
  mv -T -- "$active" "$previous"
  sync -f "$(dirname "$active")"
fi
`

export const PROMOTE_ACTIVE_GENERATION = `
set -eu
stage=$1
active=$2
expected_uid=$3
${GENERATION_AUXILIARY_IDENTITY}
[ ! -e "$active" ]
[ ! -L "$active" ]
[ -d "$stage" ]
[ ! -L "$stage" ]
[ "$(stat -c %u "$stage")" = "$expected_uid" ]
auxiliary_identity=$(generation_auxiliary_identity "$stage")
[ -f "$stage/runtime" ]
[ ! -L "$stage/runtime" ]
[ "$(stat -c %u "$stage/runtime")" = "$expected_uid" ]
[ "$(stat -c %a "$stage/runtime")" = 700 ]
[ "$(stat -c %s "$stage/runtime")" = "$4" ]
[ -f "$stage/daemon.mjs" ]
[ ! -L "$stage/daemon.mjs" ]
[ "$(stat -c %u "$stage/daemon.mjs")" = "$expected_uid" ]
[ "$(stat -c %a "$stage/daemon.mjs")" = 600 ]
[ "$(stat -c %s "$stage/daemon.mjs")" = "$5" ]
[ -f "$stage/manifest" ]
[ ! -L "$stage/manifest" ]
[ "$(stat -c %u "$stage/manifest")" = "$expected_uid" ]
[ "$(stat -c %a "$stage/manifest")" = 600 ]
[ "$(stat -c %s "$stage/manifest")" = 145 ]
runtime=$(sha256sum "$stage/runtime"); runtime=\${runtime%% *}
bundle=$(sha256sum "$stage/daemon.mjs"); bundle=\${bundle%% *}
[ "$(cat "$stage/manifest")" = "runtime $runtime\ndaemon $bundle" ]
[ "$auxiliary_identity" = "$(generation_auxiliary_identity "$stage")" ]
mv -T -- "$stage" "$active"
sync -f "$(dirname "$active")"
`

export const CLEAN_ACTIVE_PREVIOUS = `
set -eu
previous=$1
expected_uid=$2
${GENERATION_AUXILIARY_IDENTITY}
if [ ! -e "$previous" ] && [ ! -L "$previous" ]; then exit 0; fi
[ -d "$previous" ]
[ ! -L "$previous" ]
[ "$(stat -c %u "$previous")" = "$expected_uid" ]
[ "$(stat -c %a "$previous")" = 700 ]
auxiliary_identity=$(generation_auxiliary_identity "$previous")
for name in runtime daemon.mjs manifest; do
  [ -f "$previous/$name" ]
  [ ! -L "$previous/$name" ]
  [ "$(stat -c %u "$previous/$name")" = "$expected_uid" ]
done
[ "$auxiliary_identity" = "$(generation_auxiliary_identity "$previous")" ]
if [ "$auxiliary_identity" != none ]; then rm -- "$previous/phone-probe.mjs"; fi
rm -f -- "$previous/runtime" "$previous/daemon.mjs" "$previous/manifest"
rmdir -- "$previous"
sync -f "$(dirname "$previous")"
`

export const RESTORE_PREVIOUS_ACTIVE_GENERATION = `
set -eu
set -f
[ "$#" = 13 ]
root=$1
active=$2
previous=$3
rejected=$4
expected_uid=$5
shift 5
previous_runtime_digest=$1
previous_runtime_bytes=$2
previous_bundle_digest=$3
previous_bundle_bytes=$4
candidate_runtime_digest=$5
candidate_runtime_bytes=$6
candidate_bundle_digest=$7
candidate_bundle_bytes=$8
[ "$active" = "$root/active" ]
previous_name=\${previous#"$root/"}
rejected_name=\${rejected#"$root/"}
[ "$previous" = "$root/$previous_name" ]
[ "$rejected" = "$root/$rejected_name" ]
printf '%s\n' "$previous_name" | grep -Eq '^active[.]previous-[0-9a-f]{16}$'
printf '%s\n' "$rejected_name" | grep -Eq '^active[.]incoming-[0-9a-f]{16}$'
[ "$previous" != "$rejected" ]
case "$expected_uid" in (*[!0-9]*|'') exit 1;; esac
for digest in "$previous_runtime_digest" "$previous_bundle_digest" "$candidate_runtime_digest" "$candidate_bundle_digest"; do
  printf '%s\n' "$digest" | grep -Eq '^[0-9a-f]{64}$'
done
for bytes in "$previous_runtime_bytes" "$previous_bundle_bytes" "$candidate_runtime_bytes" "$candidate_bundle_bytes"; do
  case "$bytes" in (*[!0-9]*|'') exit 1;; esac
  [ "$bytes" -gt 0 ]
done
[ "$previous_runtime_bytes" -le 268435456 ]
[ "$candidate_runtime_bytes" -le 268435456 ]
[ "$previous_bundle_bytes" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ]
[ "$candidate_bundle_bytes" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ]
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]

missing() {
  [ ! -e "$1" ] && [ ! -L "$1" ]
}

${GENERATION_AUXILIARY_IDENTITY}

generation_is_exact() {
  directory=$1
  runtime_digest=$2
  runtime_bytes=$3
  bundle_digest=$4
  bundle_bytes=$5
  [ -d "$directory" ] || return 1
  [ ! -L "$directory" ] || return 1
  [ "$(stat -c %u "$directory")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$directory")" = 700 ] || return 1
  auxiliary_identity=$(generation_auxiliary_identity "$directory") || return 1
  [ -f "$directory/runtime" ] || return 1
  [ ! -L "$directory/runtime" ] || return 1
  [ "$(stat -c %u "$directory/runtime")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$directory/runtime")" = 700 ] || return 1
  [ "$(stat -c %s "$directory/runtime")" = "$runtime_bytes" ] || return 1
  actual=$(sha256sum "$directory/runtime") || return 1
  actual=\${actual%% *}
  [ "$actual" = "$runtime_digest" ] || return 1
  [ -f "$directory/daemon.mjs" ] || return 1
  [ ! -L "$directory/daemon.mjs" ] || return 1
  [ "$(stat -c %u "$directory/daemon.mjs")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$directory/daemon.mjs")" = 600 ] || return 1
  [ "$(stat -c %s "$directory/daemon.mjs")" = "$bundle_bytes" ] || return 1
  actual=$(sha256sum "$directory/daemon.mjs") || return 1
  actual=\${actual%% *}
  [ "$actual" = "$bundle_digest" ] || return 1
  [ -f "$directory/manifest" ] || return 1
  [ ! -L "$directory/manifest" ] || return 1
  [ "$(stat -c %u "$directory/manifest")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$directory/manifest")" = 600 ] || return 1
  [ "$(stat -c %s "$directory/manifest")" = 145 ] || return 1
  [ "$(stat -c %h "$directory/manifest")" = 1 ] || return 1
  [ "$(cat "$directory/manifest")" = "runtime $runtime_digest\ndaemon $bundle_digest" ] || return 1
  [ "$auxiliary_identity" = "$(generation_auxiliary_identity "$directory")" ] || return 1
}

predecessor_is_exact() {
  generation_is_exact "$1" \
    "$previous_runtime_digest" "$previous_runtime_bytes" \
    "$previous_bundle_digest" "$previous_bundle_bytes"
}

candidate_is_exact() {
  generation_is_exact "$1" \
    "$candidate_runtime_digest" "$candidate_runtime_bytes" \
    "$candidate_bundle_digest" "$candidate_bundle_bytes"
}

candidate_runtime_is_exact() {
  path=$1
  [ -f "$path" ] || return 1
  [ ! -L "$path" ] || return 1
  [ "$(stat -c %u "$path")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$path")" = 700 ] || return 1
  [ "$(stat -c %s "$path")" = "$candidate_runtime_bytes" ] || return 1
  actual=$(sha256sum "$path") || return 1
  actual=\${actual%% *}
  [ "$actual" = "$candidate_runtime_digest" ] || return 1
}

candidate_bundle_is_exact() {
  path=$1
  [ -f "$path" ] || return 1
  [ ! -L "$path" ] || return 1
  [ "$(stat -c %u "$path")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$path")" = 600 ] || return 1
  [ "$(stat -c %s "$path")" = "$candidate_bundle_bytes" ] || return 1
  actual=$(sha256sum "$path") || return 1
  actual=\${actual%% *}
  [ "$actual" = "$candidate_bundle_digest" ] || return 1
}

candidate_manifest_is_exact() {
  path=$1
  [ -f "$path" ] || return 1
  [ ! -L "$path" ] || return 1
  [ "$(stat -c %u "$path")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$path")" = 600 ] || return 1
  [ "$(stat -c %s "$path")" = 145 ] || return 1
  [ "$(stat -c %h "$path")" = 1 ] || return 1
  [ "$(cat "$path")" = "runtime $candidate_runtime_digest\ndaemon $candidate_bundle_digest" ] || return 1
}

rejected_cleanup_is_safe() {
  directory=$1
  [ -d "$directory" ] || return 1
  [ ! -L "$directory" ] || return 1
  [ "$(stat -c %u "$directory")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$directory")" = 700 ] || return 1
  foreign=$(find "$directory" -mindepth 1 -maxdepth 1 \
    ! -name runtime ! -name daemon.mjs ! -name manifest ! -name phone-probe.mjs -printf x -quit) || return 1
  [ -z "$foreign" ] || return 1
  auxiliary_identity=$(phone_probe_identity "$directory") || return 1

  runtime_present=false
  bundle_present=false
  manifest_present=false
  if ! missing "$directory/runtime"; then
    candidate_runtime_is_exact "$directory/runtime" || return 1
    runtime_present=true
  fi
  if ! missing "$directory/daemon.mjs"; then
    candidate_bundle_is_exact "$directory/daemon.mjs" || return 1
    bundle_present=true
  fi
  if ! missing "$directory/manifest"; then
    candidate_manifest_is_exact "$directory/manifest" || return 1
    manifest_present=true
  fi

  if [ "$runtime_present" = true ]; then [ "$bundle_present" = true ]; fi
  if [ "$bundle_present" = true ]; then [ "$manifest_present" = true ]; fi
  [ "$auxiliary_identity" = "$(phone_probe_identity "$directory")" ] || return 1
}

classify() {
  if candidate_is_exact "$active" 2>/dev/null &&
     predecessor_is_exact "$previous" 2>/dev/null &&
     missing "$rejected"; then
    printf 'fresh\n'
  elif missing "$active" &&
       predecessor_is_exact "$previous" 2>/dev/null &&
       candidate_is_exact "$rejected" 2>/dev/null; then
    printf 'parked\n'
  elif predecessor_is_exact "$active" 2>/dev/null &&
       missing "$previous" &&
       candidate_is_exact "$rejected" 2>/dev/null; then
    printf 'restored\n'
  elif predecessor_is_exact "$active" 2>/dev/null &&
       missing "$previous" &&
       rejected_cleanup_is_safe "$rejected" 2>/dev/null; then
    printf 'cleaning\n'
  elif predecessor_is_exact "$active" 2>/dev/null &&
       missing "$previous" && missing "$rejected"; then
    printf 'clean\n'
  else
    return 1
  fi
}

state=$(classify)
if [ "$state" = fresh ]; then
  mv -T -- "$active" "$rejected"
  sync -f "$root"
  [ "$(classify)" = parked ]
  state=parked
fi
if [ "$state" = parked ]; then
  mv -T -- "$previous" "$active"
  sync -f "$root"
  [ "$(classify)" = restored ]
  state=restored
fi
if [ "$state" = restored ] || [ "$state" = cleaning ]; then
  rejected_cleanup_is_safe "$rejected"
  for name in phone-probe.mjs runtime daemon.mjs manifest; do
    if ! missing "$rejected/$name"; then
      rejected_cleanup_is_safe "$rejected"
      rm -- "$rejected/$name"
      sync -f "$rejected"
      rejected_cleanup_is_safe "$rejected"
    fi
  done
  rejected_cleanup_is_safe "$rejected"
  rmdir -- "$rejected"
  sync -f "$root"
fi
[ "$(classify)" = clean ]
sync -f "$root"
printf 'restored-v1\n'
`
