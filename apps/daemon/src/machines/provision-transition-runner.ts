/** Command admission while the outer legacy gate crosses its one-way seal. */

import {
  OBSERVE_LEGACY_PROVISION_FENCE,
  RETIRED_LEGACY_FENCE_ASSERTIONS,
} from "./provision-gate-seal"
import type { ProvisionGateFileDescriptor } from "./provision-lock-command"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import { runTransactionCommand } from "./provision-lock-runner"

const shellSingleQuoted = (value: string): string =>
  `'${value.replaceAll("'", `'\\''`)}'`

const exactHolderScript = shellSingleQuoted(HOLD_TRANSACTION_LOCK)
const observeLegacyFence = shellSingleQuoted(OBSERVE_LEGACY_PROVISION_FENCE)
const preSealRunner = shellSingleQuoted(runTransactionCommand(9))

const RUN_LEGACY_CUTOVER_TRANSACTION_COMMAND = `
set -eu
set -f
[ "$#" -gt 6 ]
root=$1
lock=$2
gate=$3
expected_uid=$4
token=$5
holder=$6
[ "$gate" = "$root/provision.gate" ]
[ "$lock" = "$root/provision.lock" ]
[ "$holder" = ${exactHolderScript} ]
case "$expected_uid" in (*[!0-9]*|'') exit 1;; esac
case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
[ "\${#token}" = 32 ]

empty_gate_is_exact() {
  [ -f "$gate" ] || return 1
  [ ! -L "$gate" ] || return 1
  [ "$(stat -c %u "$gate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$gate")" = 600 ] || return 1
  [ "$(stat -c %s "$gate")" = 0 ] || return 1
  [ "$(stat -c %h "$gate")" = 1 ] || return 1
}

if empty_gate_is_exact 2>/dev/null; then
  exec /bin/sh -c ${preSealRunner} tend-cutover-pre-seal "$@"
fi

candidate="$root/provision.owner-$token"
closing="$root/provision.closing-$token"
anchor="$root/provision.gate.unsealed-$token"
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
${RETIRED_LEGACY_FENCE_ASSERTIONS}
candidate_is_exact() {
  [ -f "$candidate" ] || return 1
  [ ! -L "$candidate" ] || return 1
  [ "$(stat -c %u "$candidate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$candidate")" = 600 ] || return 1
  [ "$(stat -c %s "$candidate")" -le 128 ] || return 1
  [ "$(stat -c %h "$candidate")" = 1 ] || return 1
  line=$(cat "$candidate") || return 1
  set -- $line
  [ "$#" = 3 ] || return 1
  [ "$1" = "$token" ] || return 1
  printf '%s\n' "$2" | grep -Eq '^[1-9][0-9]{0,9}$' || return 1
  [ "$3" = "$expected_uid" ] || return 1
  holder_pid=$2
  [ "$line" = "$token $holder_pid $expected_uid" ] || return 1
}
holder_is_exact() {
  [ -r "/proc/$holder_pid/status" ] || return 1
  [ "$(awk '/^Uid:/{print $2}' "/proc/$holder_pid/status")" = "$expected_uid" ] || return 1
  printf '%s\\0' sh -c ${exactHolderScript} tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$holder_pid/cmdline" || return 1
  [ -e "/proc/$holder_pid/fd/9" ] || return 1
  [ "/proc/$holder_pid/fd/9" -ef "$anchor" ] || return 1
}
observe() {
  /bin/sh -c ${observeLegacyFence} tend-observe-cutover-admission \
    "$root" "$lock" "$gate" "$expected_uid" "$token"
}
transition_is_exact() {
  [ "$(observe)" = sealed-v1 ] || return 1
  gate_seal_is_exact || return 1
  lock_seal_is_exact || return 1
  anchor_is_exact || return 1
  [ "$(stat -c %h "$anchor")" = 1 ] || return 1
  if [ "$gate" -ef "$anchor" ]; then return 1; fi
  [ ! -e "$closing" ] || return 1
  [ ! -L "$closing" ] || return 1
  candidate_is_exact || return 1
  holder_is_exact || return 1
}

transition_is_exact
exec 9<"$anchor"
flock -s 9
[ "/proc/$$/fd/9" -ef "$anchor" ]
transition_is_exact
[ "/proc/$$/fd/9" -ef "/proc/$holder_pid/fd/9" ]
shift 6
exec "$@"
`

/** The inner persistent gate stays on ordinary admission throughout cutover. */
export const runCutoverTransactionCommand = (
  gateFileDescriptor: ProvisionGateFileDescriptor,
): string =>
  gateFileDescriptor === 9
    ? RUN_LEGACY_CUTOVER_TRANSACTION_COMMAND
    : runTransactionCommand(gateFileDescriptor)
