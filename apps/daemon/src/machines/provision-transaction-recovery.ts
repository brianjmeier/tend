import { LINUX_DAEMON_BUNDLE_MAX_BYTES, LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES } from "./artifact-generation"
import {
  decodePreviousBuild,
  PREVIOUS_BUILD_RECORD_CHECKS,
  type PreviousBuild,
} from "./persistent-active-custody"

export const INSPECT_LONE_PREVIOUS_BUILD = `
set -eu
[ "$#" = 2 ]
root=$1
expected_uid=$2
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
active="$root/active"
if [ -e "$active" ] || [ -L "$active" ]; then
  printf 'active-present\\n'
  exit 0
fi
previous_names=$(find "$root" -mindepth 1 -maxdepth 1 -name 'active.previous-*' -printf '%f\\n') || exit 1
previous_names=$(printf '%s\\n' "$previous_names" | sort) || exit 1
previous_count=$(printf '%s\\n' "$previous_names" | sed '/^$/d' | wc -l) || exit 1
if [ "$previous_count" != 1 ]; then
  printf 'no-previous\\n'
  exit 0
fi
name=$previous_names
${PREVIOUS_BUILD_RECORD_CHECKS}
record=$(previous_build_record "$root" "$expected_uid" "$name") || exit 1
case "$record" in
  'previous-build none') printf 'lone-previous %s none\\n' "$name" ;;
  'previous-build '*) printf 'lone-previous %s %s\\n' "$name" "\${record#previous-build }" ;;
  *) exit 1 ;;
esac
`

export type LonePreviousInspection =
  | Readonly<{ kind: "active-present" }>
  | Readonly<{ kind: "no-previous" }>
  | Readonly<{ kind: "lone-previous"; name: string; build: PreviousBuild }>

const LONE_PREVIOUS =
  /^lone-previous (active\.previous-[0-9a-f]{16}) ([A-Za-z0-9][A-Za-z0-9._+-]{0,63}|none)\n$/

export const decodeLonePreviousBuild = (
  result: Readonly<{ exitCode: number; stdout: string }>,
): LonePreviousInspection | undefined => {
  if (result.exitCode !== 0) return undefined
  if (result.stdout === "active-present\n") return { kind: "active-present" }
  if (result.stdout === "no-previous\n") return { kind: "no-previous" }
  const match = LONE_PREVIOUS.exec(result.stdout)
  if (match === null) return undefined
  const name = match[1]
  const token = match[2]
  if (name === undefined || token === undefined) return undefined
  const build = decodePreviousBuild(`previous-build ${token}\n`)
  if (build === undefined) return undefined
  return { kind: "lone-previous", name, build }
}

export const RECOVER_TRANSACTION_STATE = `
set -eu
[ "$#" = 5 ]
root=$1
expected_uid=$2
holder=$3
gate=$4
restore_argument=$5
active="$root/active"
${PREVIOUS_BUILD_RECORD_CHECKS}
validate_gate() {
  [ "$gate" = "$root/provision.gate" ]
  [ -f "$gate" ]
  [ ! -L "$gate" ]
  [ "$(stat -c %u "$gate")" = "$expected_uid" ]
  [ "$(stat -c %a "$gate")" = 600 ]
  [ "$(stat -c %s "$gate")" = 0 ]
  [ "$(stat -c %h "$gate")" = 1 ]
}
validate_gate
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
  # A start may have written a newer state document. Recovery must never
  # promote the predecessor merely because active is temporarily absent.
  [ -d "$active" ]
  [ ! -L "$active" ]
fi
phone_probe_identity() {
  auxiliary="$1/phone-probe.mjs"
  if [ -e "$auxiliary" ] || [ -L "$auxiliary" ]; then
    auxiliary_before=$(stat -c '%d %i %u %a %h %s %y %z' "$auxiliary") || return 1
    [ -f "$auxiliary" ] || return 1
    [ ! -L "$auxiliary" ] || return 1
    [ "$(stat -c %u "$auxiliary")" = "$expected_uid" ] || return 1
    [ "$(stat -c %a "$auxiliary")" = 600 ] || return 1
    [ "$(stat -c %h "$auxiliary")" = 1 ] || return 1
    auxiliary_bytes=$(stat -c %s "$auxiliary") || return 1
    [ "$auxiliary_bytes" -gt 0 ] || return 1
    [ "$auxiliary_bytes" -le ${LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES} ] || return 1
    [ "$auxiliary_before" = "$(stat -c '%d %i %u %a %h %s %y %z' "$auxiliary")" ] || return 1
    printf '%s\\n' "$auxiliary_before"
  else
    printf 'none\\n'
  fi
}
safe_generation() {
  dir=$1
  [ -d "$dir" ] || return 1
  [ ! -L "$dir" ] || return 1
  [ "$(stat -c %u "$dir")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$dir")" = 700 ] || return 1
  entries=$(find "$dir" -mindepth 1 -maxdepth 1 -printf x) || return 1
  [ "\${#entries}" -le 5 ] || return 1
  for generation_entry in runtime daemon.mjs manifest manifest.incoming phone-probe.mjs; do
    path="$dir/$generation_entry"
    if [ -e "$path" ] || [ -L "$path" ]; then
      [ -f "$path" ] || return 1
      [ ! -L "$path" ] || return 1
      [ "$(stat -c %u "$path")" = "$expected_uid" ] || return 1
      case "$generation_entry" in
        runtime)
          [ "$(stat -c %a "$path")" = 700 ] || return 1
          [ "$(stat -c %s "$path")" -gt 0 ] || return 1
          [ "$(stat -c %s "$path")" -le 268435456 ] || return 1 ;;
        daemon.mjs)
          [ "$(stat -c %a "$path")" = 600 ] || return 1
          [ "$(stat -c %s "$path")" -gt 0 ] || return 1
          [ "$(stat -c %s "$path")" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ] || return 1 ;;
        manifest|manifest.incoming)
          [ "$(stat -c %a "$path")" = 600 ] || return 1
          [ "$(stat -c %s "$path")" -le 145 ] || return 1 ;;
        phone-probe.mjs)
          phone_probe_identity "$dir" > /dev/null || return 1 ;;
      esac
    fi
  done
  foreign=$(find "$dir" -mindepth 1 -maxdepth 1 \
    ! -name runtime ! -name daemon.mjs ! -name manifest \
    ! -name manifest.incoming ! -name phone-probe.mjs -printf x -quit) || return 1
  [ -z "$foreign" ] || return 1
}
manifest_is_valid() {
  generation_directory=$1
  manifest_path=$2
  [ -f "$manifest_path" ] || return 1
  [ ! -L "$manifest_path" ] || return 1
  [ "$(stat -c %u "$manifest_path")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$manifest_path")" = 600 ] || return 1
  [ "$(stat -c %s "$manifest_path")" = 145 ] || return 1
  [ "$(wc -l < "$manifest_path")" = 2 ] || return 1
  runtime_digest=$(sed -n 's/^runtime \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$manifest_path") || return 1
  bundle_digest=$(sed -n 's/^daemon \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$manifest_path") || return 1
  [ -n "$runtime_digest" ] || return 1
  [ -n "$bundle_digest" ] || return 1
  [ "$(stat -c %s "$generation_directory/runtime")" -le 268435456 ] || return 1
  actual=$(sha256sum "$generation_directory/runtime") || return 1
  actual=\${actual%% *}
  [ "$actual" = "$runtime_digest" ] || return 1
  [ "$(stat -c %s "$generation_directory/daemon.mjs")" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ] || return 1
  actual=$(sha256sum "$generation_directory/daemon.mjs") || return 1
  actual=\${actual%% *}
  [ "$actual" = "$bundle_digest" ] || return 1
}
generation_is_recoverable() {
  generation_directory=$1
  safe_generation "$generation_directory" || return 1
  [ -f "$generation_directory/runtime" ] || return 1
  [ -f "$generation_directory/daemon.mjs" ] || return 1
  if manifest_is_valid "$generation_directory" "$generation_directory/manifest"; then
    return 0
  fi
  manifest_is_valid "$generation_directory" "$generation_directory/manifest.incoming"
}
generation_probe_inventory=''
record_generation_probe() {
  safe_generation "$1" || return 1
  recorded_probe=$(phone_probe_identity "$1") || return 1
  [ "$recorded_probe" = "$(phone_probe_identity "$1")" ] || return 1
  recorded_name=\${1#"$root/"}
  generation_probe_inventory="$generation_probe_inventory
$recorded_name $recorded_probe"
}
recorded_probe_identity() {
  requested_name=\${1#"$root/"}
  while IFS= read -r probe_record; do
    case "$probe_record" in
      "$requested_name "*) printf '%s\\n' "\${probe_record#"$requested_name "}"; return 0 ;;
    esac
  done <<TEND_PROBE_INVENTORY
$generation_probe_inventory
TEND_PROBE_INVENTORY
  return 1
}
assert_generation_probe_inventory() {
  while IFS= read -r probe_record; do
    [ -n "$probe_record" ] || continue
    probe_name=\${probe_record%% *}
    probe_directory="$root/$probe_name"
    if [ -e "$probe_directory" ] || [ -L "$probe_directory" ]; then
      safe_generation "$probe_directory" || return 1
      [ "\${probe_record#"$probe_name "}" = "$(phone_probe_identity "$probe_directory")" ] || return 1
    fi
  done <<TEND_PROBE_INVENTORY
$generation_probe_inventory
TEND_PROBE_INVENTORY
}
valid_generation() {
  generation_directory=$1
  generation_is_recoverable "$generation_directory" || return 1
  if ! manifest_is_valid "$generation_directory" "$generation_directory/manifest"; then
    manifest_is_valid "$generation_directory" "$generation_directory/manifest.incoming" || return 1
    assert_generation_probe_inventory || return 1
    rm -f -- "$generation_directory/manifest" || return 1
    assert_generation_probe_inventory || return 1
    mv -T -- "$generation_directory/manifest.incoming" "$generation_directory/manifest" || return 1
    sync -f "$generation_directory" || return 1
  fi
  manifest_is_valid "$generation_directory" "$generation_directory/manifest" || return 1
  if [ -e "$generation_directory/manifest.incoming" ]; then
    assert_generation_probe_inventory || return 1
    rm -f -- "$generation_directory/manifest.incoming" || return 1
  fi
}
remove_generation() {
  remove_directory=$1
  safe_generation "$remove_directory"
  assert_generation_probe_inventory
  if [ "$(recorded_probe_identity "$remove_directory")" != none ]; then rm -- "$remove_directory/phone-probe.mjs"; fi
  rm -f -- "$remove_directory/runtime" "$remove_directory/daemon.mjs" "$remove_directory/manifest" "$remove_directory/manifest.incoming"
  rmdir -- "$remove_directory"
}
# Classify names before filtering them into the exact generation inventory.
# A reserved prefix with any malformed suffix fails before recovery mutates.
root_inventory=$(find "$root" -mindepth 1 -maxdepth 1 -printf '%f\n') || exit 1
root_inventory=$(printf '%s\n' "$root_inventory" | sort) || exit 1
while IFS= read -r name; do
  case "$name" in
    active.incoming-*|active.previous-*)
      printf '%s\n' "$name" |
        grep -q '^active\\.\\(incoming\\|previous\\)-[0-9a-f]\\{16\\}$' || exit 1 ;;
  esac
done <<TEND_ROOT_INVENTORY
$root_inventory
TEND_ROOT_INVENTORY
generation_inventory=$(find "$root" -mindepth 1 -maxdepth 1 \
  \\( -name 'active.incoming-*' -o -name 'active.previous-*' \\) \
  -printf '%f\n') || exit 1
generation_inventory=$(printf '%s\n' "$generation_inventory" | sort) || exit 1
generations() {
  for inventory_name in $generation_inventory; do
    if [ -e "$root/$inventory_name" ] || [ -L "$root/$inventory_name" ]; then
      printf '%s\n' "$inventory_name"
    fi
  done
}
if [ -e "$intent" ]; then
  # A started candidate may have changed the state schema. Preserve both
  # generations even if one is now damaged; refuse before cleanup instead of
  # deleting custody that only a human can safely reconcile.
  generation_is_recoverable "$active"
  previous_count=0
  for generation_name in $(generations | sed -n '/^active\.previous-/p'); do
    previous_count=$((previous_count + 1))
    generation_is_recoverable "$root/$generation_name"
  done
  [ "$previous_count" -le 1 ]
fi
if [ -e "$active" ] || [ -L "$active" ]; then
  record_generation_probe "$active"
fi
for name in $(generations); do
  record_generation_probe "$root/$name"
done

# Inventory every other exact Tend recovery name before any rollback,
# promotion, or cleanup mutates the private root.
artifacts="$root/artifacts"
if [ -e "$artifacts" ] || [ -L "$artifacts" ]; then
  [ -d "$artifacts" ]
  [ ! -L "$artifacts" ]
  [ "$(stat -c %u "$artifacts")" = "$expected_uid" ]
  [ "$(stat -c %a "$artifacts")" = 700 ]
  validate_cache_file() {
    path=$1
    mode=$2
    maximum=$3
    [ -f "$path" ]
    [ ! -L "$path" ]
    [ "$(stat -c %u "$path")" = "$expected_uid" ]
    [ "$(stat -c %a "$path")" = "$mode" ]
    [ "$(stat -c %s "$path")" -le "$maximum" ]
  }
  validate_cache_directory() {
    dir=$1
    [ -d "$dir" ]
    [ ! -L "$dir" ]
    [ "$(stat -c %u "$dir")" = "$expected_uid" ]
    [ "$(stat -c %a "$dir")" = 700 ]
  }
  validate_cache_entry() {
    name=$1
    dir="$artifacts/$name"
    case "$name" in
      bun-*)
        if printf '%s\n' "$name" | grep -q '^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$'; then
          [ "\${#name}" -le 127 ]
          validate_cache_directory "$dir"
          [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 2 ]
          find "$dir" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
            while IFS= read -r entry; do
              case "$entry" in
                runtime.gz) validate_cache_file "$dir/$entry" 600 67108864 ;;
                runtime) validate_cache_file "$dir/$entry" 700 268435456 ;;
                *) exit 1 ;;
              esac
            done
        elif printf '%s\n' "$name" | grep -q '^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$'; then
          [ "\${#name}" -le 101 ]
          validate_cache_directory "$dir"
          [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 1 ]
          validate_cache_file "$dir/runtime" 700 268435456
          [ "$(stat -c %s "$dir/runtime")" -gt 0 ]
        else
          exit 1
        fi ;;
      daemon-*)
        if printf '%s\n' "$name" | grep -q '^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$'; then
          [ "\${#name}" -le 162 ]
          validate_cache_directory "$dir"
          [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 1 ]
          find "$dir" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
            while IFS= read -r entry; do
              case "$entry" in
                daemon.mjs) validate_cache_file "$dir/$entry" 600 ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ;;
                *) exit 1 ;;
              esac
            done
        elif printf '%s\n' "$name" | grep -q '^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$'; then
          [ "\${#name}" -le 136 ]
          validate_cache_directory "$dir"
          [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 1 ]
          validate_cache_file "$dir/daemon.mjs" 600 ${LINUX_DAEMON_BUNDLE_MAX_BYTES}
          [ "$(stat -c %s "$dir/daemon.mjs")" -gt 0 ]
        else
          exit 1
        fi ;;
    esac
  }
  find "$artifacts" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
    while IFS= read -r name; do
      case "$name" in
        bun-*|daemon-*) validate_cache_entry "$name" ;;
      esac
    done
  find "$artifacts" -mindepth 1 -maxdepth 1 -printf '%f\n' |
    sed -n '/^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$/p; /^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$/p' | sort |
    while read -r name; do
      stage="$artifacts/$name"
      [ -d "$stage" ]
      [ ! -L "$stage" ]
      [ "$(stat -c %u "$stage")" = "$expected_uid" ]
      [ "$(stat -c %a "$stage")" = 700 ]
      [ "$(find "$stage" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 3 ]
      for entry in $(find "$stage" -mindepth 1 -maxdepth 1 -printf '%f\n'); do
        case "$entry" in runtime.gz|runtime|daemon.mjs) ;;
          *) exit 1 ;;
        esac
        path="$stage/$entry"
        [ -f "$path" ]
        [ ! -L "$path" ]
        [ "$(stat -c %u "$path")" = "$expected_uid" ]
        case "$entry" in
          runtime.gz)
            [ "$(stat -c %a "$path")" = 600 ]
            [ "$(stat -c %s "$path")" -le 67108864 ] ;;
          runtime)
            [ "$(stat -c %a "$path")" = 700 ]
            [ "$(stat -c %s "$path")" -le 268435456 ] ;;
          daemon.mjs)
            [ "$(stat -c %a "$path")" = 600 ]
            [ "$(stat -c %s "$path")" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ] ;;
        esac
      done
    done
fi
lock="$root/provision.lock"
find "$root" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
  while IFS= read -r name; do
    case "$name" in
      provision.gate) validate_gate ;;
      provision.closing-*)
        printf '%s\n' "$name" |
          grep -q '^provision\\.closing-[0-9a-f]\\{32\\}$' || exit 1
        closing="$root/$name"
        [ -f "$closing" ]
        [ ! -L "$closing" ]
        [ "$(stat -c %u "$closing")" = "$expected_uid" ]
        [ "$(stat -c %a "$closing")" = 600 ]
        [ "$(stat -c %s "$closing")" -le 128 ]
        [ "$(stat -c %h "$closing")" = 1 ]
        line=$(cat "$closing")
        set -- $line
        [ "$#" = 3 ]
        token=$1
        pid=$2
        [ "provision.closing-$token" = "$name" ]
        printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
        [ "$3" = "$expected_uid" ] ;;
      provision.owner-*)
        printf '%s\n' "$name" |
          grep -q '^provision\\.owner-[0-9a-f]\\{32\\}$' || exit 1
        candidate="$root/$name"
        [ -f "$candidate" ]
        [ ! -L "$candidate" ]
        [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
        [ "$(stat -c %a "$candidate")" = 600 ]
        [ "$(stat -c %s "$candidate")" -le 128 ]
        # An empty candidate is an aborted write (a full disk, a holder
        # killed between create and print): a holder writes its three words
        # before it ever links, so an empty file is never the lock's other
        # name. It is junk, not evidence — remove it rather than refuse every
        # recovery after it forever (dev-brian, 2026-08-28).
        if [ "$(stat -c %s "$candidate")" = 0 ] && ! [ "$candidate" -ef "$root/provision.lock" ]; then
          assert_generation_probe_inventory
          rm -f -- "$candidate"
          continue
        fi
        line=$(cat "$candidate")
        set -- $line
        [ "$#" = 3 ]
        token=$1
        pid=$2
        [ "provision.owner-$token" = "$name" ]
        printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
        [ "$3" = "$expected_uid" ] ;;
    esac
  done
find "$root" -mindepth 1 -maxdepth 1 -name 'provision.owner-*' -printf '%f\n' |
  sed -n '/^provision\\.owner-[0-9a-f]\\{32\\}$/p' | sort |
  while read -r name; do
    candidate="$root/$name"
    [ -f "$candidate" ]
    [ ! -L "$candidate" ]
    [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
    [ "$(stat -c %a "$candidate")" = 600 ]
    [ "$(stat -c %s "$candidate")" -le 128 ]
  done
active_state=missing
active_was_valid=false
if [ -e "$active" ] || [ -L "$active" ]; then
  if valid_generation "$active"; then
    active_state=valid
    active_was_valid=true
  else
    safe_generation "$active"
    active_state=invalid
  fi
else
  restore=""
  claimed_name=""
  claimed_build=""
  case "$restore_argument" in
    skip) ;;
    restore:*)
      claimed="\${restore_argument#restore:}"
      claimed_name="\${claimed%%:*}"
      claimed_build="\${claimed#*:}"
      [ "$claimed_name" != "$claimed" ]
      printf '%s\\n' "$claimed_name" | grep -Eq '^active[.]previous-[0-9a-f]{16}$'
      printf '%s\\n' "$claimed_build" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$' ;;
    *) exit 1 ;;
  esac
  previous_total=0
  for generation_name in $(generations | sed -n '/^active\.previous-/p'); do
    if generation_is_recoverable "$root/$generation_name"; then
      previous_total=$((previous_total + 1))
      if [ -n "$claimed_name" ] && [ "$generation_name" = "$claimed_name" ]; then
        recorded_build=$(previous_build_record "$root" "$expected_uid" "$generation_name") || exit 1
        if [ "$recorded_build" = "previous-build $claimed_build" ]; then
          restore="$root/$generation_name"
        fi
      fi
    fi
  done
  [ "$previous_total" -le 1 ]
  if [ -z "$restore" ]; then
    valid_incoming_count=0
    for generation_name in $(generations | sed -n '/^active\.incoming-/p'); do
      if generation_is_recoverable "$root/$generation_name"; then
        valid_incoming_count=$((valid_incoming_count + 1))
        restore="$root/$generation_name"
      fi
    done
    [ "$valid_incoming_count" -le 1 ]
  fi
  if [ -n "$restore" ]; then
    valid_generation "$restore"
    assert_generation_probe_inventory
    restored_probe=$(recorded_probe_identity "$restore")
    mv -T -- "$restore" "$active"
    restored_name=\${restore#"$root/"}
    case "$restored_name" in
      active.previous-*)
        restored_record="$root/previous-build-\${restored_name#active.previous-}"
        if [ -e "$restored_record" ] || [ -L "$restored_record" ]; then
          previous_build_record "$root" "$expected_uid" "$restored_name" > /dev/null || exit 1
          rm -- "$restored_record" || exit 1
        fi ;;
    esac
    generation_probe_inventory="$generation_probe_inventory
active $restored_probe"
    assert_generation_probe_inventory
    sync -f "$root"
    active_state=valid
  fi
fi
if [ "$active_state" != invalid ]; then
  for generation_name in $(generations); do
    if [ "$active_was_valid" = true ]; then
      case "$generation_name" in
        active.previous-*)
          if generation_is_recoverable "$root/$generation_name"; then continue; fi ;;
      esac
    fi
    remove_generation "$root/$generation_name"
  done
fi

artifacts="$root/artifacts"
if [ -e "$artifacts" ] || [ -L "$artifacts" ]; then
  [ -d "$artifacts" ]
  [ ! -L "$artifacts" ]
  [ "$(stat -c %u "$artifacts")" = "$expected_uid" ]
  [ "$(stat -c %a "$artifacts")" = 700 ]
  stages() {
    find "$artifacts" -mindepth 1 -maxdepth 1 -printf '%f\n' |
      sed -n '/^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$/p; /^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$/p' | sort
  }
  for name in $(stages); do
    stage="$artifacts/$name"
    assert_generation_probe_inventory
    [ -d "$stage" ]
    [ ! -L "$stage" ]
    [ "$(stat -c %u "$stage")" = "$expected_uid" ]
    [ "$(stat -c %a "$stage")" = 700 ]
    [ "$(find "$stage" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 3 ]
    for entry in $(find "$stage" -mindepth 1 -maxdepth 1 -printf '%f\n'); do
      case "$entry" in runtime.gz|runtime|daemon.mjs) ;;
        *) exit 1 ;;
      esac
      path="$stage/$entry"
      [ -f "$path" ]
      [ ! -L "$path" ]
      [ "$(stat -c %u "$path")" = "$expected_uid" ]
      case "$entry" in
        runtime.gz)
          [ "$(stat -c %a "$path")" = 600 ]
          [ "$(stat -c %s "$path")" -le 67108864 ] ;;
        runtime)
          [ "$(stat -c %a "$path")" = 700 ]
          [ "$(stat -c %s "$path")" -le 268435456 ] ;;
        daemon.mjs)
          [ "$(stat -c %a "$path")" = 600 ]
          [ "$(stat -c %s "$path")" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ] ;;
      esac
    done
  done
  for name in $(stages); do
    stage="$artifacts/$name"
    assert_generation_probe_inventory
    rm -f -- "$stage/runtime.gz" "$stage/runtime" "$stage/daemon.mjs"
    rmdir -- "$stage"
  done
fi

lock="$root/provision.lock"
owners() {
  find "$root" -mindepth 1 -maxdepth 1 -name 'provision.owner-*' -printf '%f\n' |
    sed -n '/^provision\\.owner-[0-9a-f]\\{32\\}$/p' | sort
}
for name in $(owners); do
  candidate="$root/$name"
  [ -f "$candidate" ]
  [ ! -L "$candidate" ]
  [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
  [ "$(stat -c %a "$candidate")" = 600 ]
  [ "$(stat -c %s "$candidate")" -le 128 ]
done
owners | while read -r name; do
    candidate="$root/$name"
    if [ -f "$lock" ] && [ ! -L "$lock" ] && [ "$candidate" -ef "$lock" ]; then continue; fi
    [ -f "$candidate" ]
    [ ! -L "$candidate" ]
    [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
    [ "$(stat -c %a "$candidate")" = 600 ]
    [ "$(stat -c %s "$candidate")" -le 128 ]
    line=$(cat "$candidate")
    set -- $line
    [ "$#" = 3 ]
    token=$1
    pid=$2
    case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
    [ "\${#token}" = 32 ]
    [ "provision.owner-$token" = "$name" ]
    printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
    [ "$3" = "$expected_uid" ]
    if [ -r "/proc/$pid/status" ] &&
       [ "$(awk '/^Uid:/{print $2}' "/proc/$pid/status")" = "$expected_uid" ] &&
       printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$pid/cmdline"; then
      continue
    fi
    assert_generation_probe_inventory
    rm -f -- "$candidate"
  done
find "$root" -mindepth 1 -maxdepth 1 -name 'provision.closing-*' -printf '%f\n' |
  sed -n '/^provision\\.closing-[0-9a-f]\\{32\\}$/p' | sort |
  while read -r name; do
    closing="$root/$name"
    line=$(cat "$closing")
    set -- $line
    [ "$#" = 3 ]
    token=$1
    pid=$2
    case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
    [ "\${#token}" = 32 ]
    [ "provision.closing-$token" = "$name" ]
    printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
    [ "$3" = "$expected_uid" ]
    if [ -r "/proc/$pid/status" ] &&
       [ "$(awk '/^Uid:/{print $2}' "/proc/$pid/status")" = "$expected_uid" ] &&
       printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$pid/cmdline"; then
      exit 1
    fi
    assert_generation_probe_inventory
    rm -f -- "$closing"
  done
printf '%s\n' "$active_state"
`
