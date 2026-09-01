/** Byte-exact compatibility contracts for remote provision gates. */

export const PROVISION_GATE_SEAL_V1 =
  "tend-provision-gate-sealed-v1\n"

export const PROVISION_LOCK_SEAL_V1 =
  "tend-provision-lock-sealed-v1\n"

/** Expects `root`, `gate`, and `expected_uid` in the calling shell. */
export const ASSERT_EXACT_EMPTY_PROVISION_GATE = `[ "$gate" = "$root/provision.gate" ]
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %s "$gate")" = 0 ]
[ "$(stat -c %h "$gate")" = 1 ]`
