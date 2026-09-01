/** Module-owned command admission through one exact provision holder. */

import type { ProvisionGateFileDescriptor } from "./provision-lock-command"
import { ASSERT_EXACT_EMPTY_PROVISION_GATE } from "./provision-gate-seal"

/* Commands hold the stable gate shared through payload exit. The holder's
 * exclusive cleanup therefore cannot remove ownership before admitted work
 * drains, and queued work re-proves the complete holder after locking. */
export const runTransactionCommand = (
  gateFileDescriptor: ProvisionGateFileDescriptor,
): string => `
set -eu
root=$1
lock=$2
gate=$3
expected_uid=$4
token=$5
holder=$6
shift 6
[ "$#" -gt 0 ]
closing="$root/provision.closing-$token"
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
exec ${gateFileDescriptor}<"$gate"
flock -s ${gateFileDescriptor}
[ "/proc/$$/fd/${gateFileDescriptor}" -ef "$gate" ]
[ ! -e "$closing" ]
[ ! -L "$closing" ]
[ -f "$lock" ]
[ ! -L "$lock" ]
[ "$(stat -c %u "$lock")" = "$expected_uid" ]
[ "$(stat -c %a "$lock")" = 600 ]
[ "$(stat -c %s "$lock")" -le 128 ]
line=$(cat "$lock")
printf '%s\n' "$line" | grep -Eq "^$token [1-9][0-9]{0,9} $expected_uid$"
set -- $line "$@"
[ "$#" -ge 4 ]
[ "$1" = "$token" ]
pid=$2
[ "$3" = "$expected_uid" ]
candidate="$root/provision.owner-$token"
[ -f "$candidate" ]
[ ! -L "$candidate" ]
[ "$(stat -c %u "$candidate")" = "$expected_uid" ]
[ "$(stat -c %a "$candidate")" = 600 ]
[ "$(stat -c %s "$candidate")" -le 128 ]
[ "$candidate" -ef "$lock" ]
[ ! -e "$closing" ]
[ ! -L "$closing" ]
[ -r "/proc/$pid/status" ]
[ "$(awk '/^Uid:/{print $2}' "/proc/$pid/status")" = "$expected_uid" ]
printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$pid/cmdline"
shift 3
exec "$@"
`
