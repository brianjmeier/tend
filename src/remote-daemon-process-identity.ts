/** Exact Linux process identity shared by daemon admission and retirement. */

export const EXACT_ACTIVE_REMOTE_DAEMON_PROCESS = `
process_is_exact() {
  candidate_runtime=$1
  [ -r "$proc_root/$pid/status" ] || return 1
  [ "$(awk '/^Uid:/{print $2}' "$proc_root/$pid/status")" = "$expected_uid" ] || return 1
  [ "$(readlink "$proc_root/$pid/exe")" = "$candidate_runtime" ] || return 1
  printf '%s\\0' "$@" | cmp -s - "$proc_root/$pid/cmdline"
}
`
