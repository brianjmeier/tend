#!/bin/bash
set +x
set -euo pipefail
tool_mask=$(umask)
umask 077

usage="usage: bash tooling/release/mobile-upgrade.sh ios <absolute old simulator .app> <absolute new simulator .app> <old version> <new version>"
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

refuse() { printf 'mobile-upgrade refused: %s\n' "$*" >&2; exit 2; }
fail() { printf 'mobile-upgrade failed: %s\n' "$*" >&2; exit 1; }
say() { printf 'mobile-upgrade: %s\n' "$*"; }

[[ $# -eq 5 ]] || refuse "$usage"
platform=$1 old=$2 new=$3 old_version=$4 new_version=$5
[[ "$platform" == ios ]] || refuse "$usage"
for build in "$old" "$new"; do [[ "$build" == /* ]] || refuse "$build is not an absolute path"; done
[[ "$old" != "$new" ]] || refuse "the old and new builds are the same file"
for version in "$old_version" "$new_version"; do
  [[ "$version" =~ ^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$ ]] || refuse "$version is not a version like 0.1.77"
done

is_newer() {
  local -a was now
  local at
  IFS=. read -r -a was <<<"$1"
  IFS=. read -r -a now <<<"$2"
  for at in 0 1 2; do
    if (( now[at] != was[at] )); then (( now[at] > was[at] )); return; fi
  done
  return 1
}
is_newer "$old_version" "$new_version" || refuse "$new_version is not newer than $old_version"
[[ "${BASE_DIR:-}" == /* && -f "$BASE_DIR/tooling/release/mobile-peer.ts" ]] || refuse "BASE_DIR must name the absolute source folder of $old_version, whose Home the old app pairs with"

scratch=""
make_scratch() {
  scratch=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/tend-mobile-upgrade.XXXXXXXX")
}
explain_failure() {
  [[ -n "$scratch" && -f "$scratch/ui-test.log" ]] || return 0
  printf "mobile-upgrade evidence: the UI runner's actions and the app's refusal\n" >&2
  grep -E '^ +t = +[0-9.]+s |TEND_PAIR_REASON ' "$scratch/ui-test.log" | grep -Fv '://' | cut -c1-300 | tail -n 60 >&2
  [[ -s "$scratch/peer.log" ]] || return 0
  printf "mobile-upgrade evidence: the pairing fixture's reports\n" >&2
  grep -E '^([0-9TZ:.-]+ (relay|phone)|error|[A-Za-z]*Error): ' "$scratch/peer.log" | grep -Fv '://' | cut -c1-300 | tail -n 30 >&2
}
drop_scratch() {
  if [[ -n "$scratch" && -d "$scratch" && "$(basename "$scratch")" == tend-mobile-upgrade.* ]]; then rm -rf -- "$scratch"; fi
}

bounded() {
  local signal=TERM
  if [[ "$1" == --kill ]]; then signal=KILL; shift; fi
  local limit=$1 status=0 job watch
  shift
  "$@" &
  job=$!
  (
    sleep "$limit"
    if [[ -n "${UI_WATCHDOG:-}" ]]; then : > "$UI_WATCHDOG"; fi
    kill "-$signal" "$job"
  ) >/dev/null 2>&1 &
  watch=$!
  wait "$job" || status=$?
  kill "$watch" >/dev/null 2>&1 || true
  wait "$watch" >/dev/null 2>&1 || true
  return "$status"
}

poll() {
  local limit=$1 deadline
  shift
  deadline=$((SECONDS + limit))
  until "$@"; do
    (( SECONDS < deadline )) || return 1
    sleep 0.5
  done
}

token() { od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'; }

heading='Pair this [A-Za-z]+ with Tend'
board_label="Blue Orchard"

visible_board() {
  local check=$1
  poll 60 "$check" || fail "the upgraded app never displayed $board_label"
  sleep 1
  "$check" || fail "$board_label disappeared after the first frame"
  say "the upgraded app rendered $board_label in two consecutive observations"
}

expect_number() {
  local platform_name=$1 which=$2 actual=$3 expected
  [[ "${OLD_NUMBER:-}" =~ ^[1-9][0-9]{0,9}$ && "${BUILD_NUMBER:-}" =~ ^[1-9][0-9]{0,9}$ ]] || refuse "OLD_NUMBER and BUILD_NUMBER are required positive decimals"
  (( BUILD_NUMBER > OLD_NUMBER )) || refuse "the requested build numbers must increase"
  if [[ "$which" == old ]]; then expected=$OLD_NUMBER; else expected=$BUILD_NUMBER; fi
  [[ "$actual" == "$expected" ]] || refuse "$which $platform_name build number $actual differs from $expected"
}

peer_pid=""
stop_peer() {
  if [[ -n "$peer_pid" ]]; then
    kill -TERM "$peer_pid" >/dev/null 2>&1 || true
    wait "$peer_pid" || true
    peer_pid=""
  fi
}

peer_wrote() {
  kill -0 "$peer_pid" 2>/dev/null || fail "the pairing fixture stopped before completing the check"
  [[ -s "$peer/$1" ]]
}

start_peer() {
  local step=$1 from=$here
  if [[ "$step" == old ]]; then from=$BASE_DIR/tooling/release; fi
  bun "$from/mobile-peer.ts" "$peer" "$step" "" >"$scratch/peer.log" 2>&1 &
  peer_pid=$!
  local started=$SECONDS
  poll 150 peer_wrote "$step.ready" || fail "the $step pairing fixture did not become ready"
  say "the $step pairing fixture was ready in $((SECONDS - started))s"
}

connected() {
  poll 75 peer_wrote "$1.connected" || fail "$1 launch did not authenticate and open the board stream"
  if [[ "$1" == new ]]; then
    cmp -s "$peer/old.connected" "$peer/new.connected" || fail "the device identity changed"
  fi
  say "$1 launch authenticated the paired device and opened its board stream"
}

plist() { plutil -extract "$2" "$3" -o - "$1/Info.plist" 2>/dev/null; }

ios_preflight() {
  [[ "$(uname -s)" == Darwin ]] || refuse "the iOS simulator needs macOS"
  local build which
  for build in "$old" "$new"; do [[ -d "$build" && ! -L "$build" && -f "$build/Info.plist" ]] || refuse "$build is not an app with an Info.plist"; done
  bundle=$(plist "$old" CFBundleIdentifier raw || true)
  [[ "$bundle" =~ ^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$ ]] || refuse "the old build names no bundle identifier"
  [[ "$(plist "$new" CFBundleIdentifier raw || true)" == "$bundle" ]] || refuse "the new build is $(plist "$new" CFBundleIdentifier raw || true), not $bundle"
  [[ "$bundle" == dev.tend.window ]] || refuse "unexpected iOS application identifier"
  for which in old new; do
    if [[ $which == old ]]; then build=$old version=$old_version; else build=$new version=$new_version; fi
    [[ "$(plist "$build" CFBundleShortVersionString raw || true)" == "$version" ]] || refuse "the $which build says it is $(plist "$build" CFBundleShortVersionString raw || true), not $version"
    expect_number iOS "$which" "$(plist "$build" CFBundleVersion raw || true)"
    [[ "$(plist "$build" CFBundleSupportedPlatforms json || true)" == *'"iPhoneSimulator"'* ]] || refuse "the $which build is not made for the iOS simulator"
    [[ "$(plist "$build" UIDeviceFamily json | tr -d ' \n' || true)" =~ ^\[(1,2|2,1)\]$ ]] || refuse "the $which build does not run on both iPhone and iPad"
    [[ -f "$build/$(plist "$build" CFBundleExecutable raw || true)" ]] || refuse "the $which build has no executable"
  done
  executable=$(plist "$new" CFBundleExecutable raw)
  command -v xcrun >/dev/null || refuse "xcrun is missing: install Xcode"
}

devices=""
booting=""
startup_stalled=false
runner_bundle=dev.tend.gate.PairingTests.xctrunner
ios_cleanup() {
  local status=$?
  set +e
  if [[ "$status" != 0 ]]; then explain_failure; fi
  stop_peer
  if [[ -n "$booting" ]]; then wait "$booting" || true; fi
  local owned
  for owned in $devices; do
    bounded 120 xcrun simctl shutdown "$owned" >/dev/null 2>&1
    bounded 120 xcrun simctl delete "$owned" >/dev/null 2>&1
  done
  drop_scratch
  exit "$status"
}

sim() { bounded 300 xcrun simctl "$@"; }

read_screen() {
  sim io "$udid" screenshot --type=png "$scratch/screen.png" >/dev/null 2>&1 || return 1
  bounded --kill 10 "$scratch/mobile-ios" read "$scratch/screen.png" >"$scratch/screen.txt" 2>/dev/null || return 1
}

page_reads() {
  read_screen || return 1
  local screen="$scratch/screen.txt"
  grep -qiE "$heading" "$screen" ||
    { grep -iwq 'Scan' "$screen" && grep -iFq 'Type a code' "$screen"; }
}

ios_board() {
  is_running "$pid" && read_screen && grep -iFq "$board_label" "$scratch/screen.txt"
}

is_running() { [[ "$(ps -o comm= -p "$1" 2>/dev/null)" == */"$executable" ]]; }
is_gone() { ! kill -0 "$1" 2>/dev/null; }

installed_app() {
  local app
  app=$(sim get_app_container "$udid" "$bundle" app)
  [[ "$(plist "$app" CFBundleShortVersionString raw)" == "$1" ]] || fail "$family holds $bundle $(plist "$app" CFBundleShortVersionString raw), not $1"
  expect_number iOS "$2" "$(plist "$app" CFBundleVersion raw || true)"
  local source=$old file
  if [[ "$2" == new ]]; then source=$new; fi
  [[ "$(plist "$app" CFBundleIdentifier raw)" == "$bundle" ]] || fail "the installed application identifier changed"
  for file in "$executable" "$executable.debug.dylib"; do
    if [[ -e "$source/$file" || -e "$app/$file" ]]; then
      cmp -s "$source/$file" "$app/$file" || fail "$family installed bytes differ for $file"
    fi
  done
}

launch_ios() {
  local which=$1 launched
  launched=$(sim launch "$udid" "$bundle")
  [[ "$launched" =~ ^$bundle:\ ([0-9]+)$ ]] || fail "the $which app did not launch on $family: $launched"
  pid=${BASH_REMATCH[1]}
  if [[ "$which" == old ]]; then
    poll 180 page_reads || fail "the old app never showed its pairing page on $family"
    page_reads || fail "the old app lost its pairing page on $family"
  else
    connected new
    visible_board ios_board
  fi
  is_running "$pid" || fail "the $which app stopped on $family"
  say "the $which app is running on $family in process $pid"
}

ui_test() {
  local phase=$1 spec=$2 method=$3 log=$4
  local watchdog="$scratch/$family-$phase.deadline" status=0 started=$SECONDS marker entered=false
  local epoch elapsed alerted=false
  epoch=$(date +%s)
  startup_stalled=false
  rm -rf -- "$watchdog" "$scratch/$family-$phase.xcresult"
  local selection=("-only-testing:PairingTests/PairingTests/$method")
  if [[ "$phase" == preflight ]]; then selection+=("-only-testing:PairingTests/EntryTests"); fi
  say "$family $phase: starting the UI runner"
  UI_WATCHDOG=$watchdog bounded 180 xcodebuild test-without-building -xctestrun "$spec" \
    -destination "platform=iOS Simulator,id=$udid" "${selection[@]}" \
    -parallel-testing-enabled NO -enableCodeCoverage NO -enablePerformanceTestsDiagnostics NO -collect-test-diagnostics never \
    -resultBundlePath "$scratch/$family-$phase.xcresult" >"$log" 2>&1 || status=$?
  for marker in runner-started runner-ready test-entered link-verified relay-ready relay-unavailable activating app-active app-backgrounded link-returned link-foreground offer-resumed offer-visible code-mismatch code-confirmed confirmed offer-dismissed pair-refused dial-failed seal-failed route-away code-refused board-timeout original-board system-alert app-alert synthesis-error element-error automation-error case-passed; do
    if grep -Fq "TEND_PAIR_STAGE $marker" "$log"; then
      entered=true
      if [[ "$marker" == system-alert || "$marker" == app-alert ]]; then alerted=true; fi
      elapsed=$(awk -v marker="$marker" -v start="$epoch" '
        NF >= 4 && $(NF-3) == "TEND_PAIR_STAGE" && $(NF-2) == marker && $(NF-1) == "at" && $NF ~ /^[0-9]+$/ {
          printf " after %ds", $NF - start
          exit
        }' "$log")
      say "$family $phase: $marker$elapsed"
    fi
  done
  if [[ "$phase" == pairing ]]; then
    [[ ! -s "$peer/old.health" ]] || say "$family pairing: relay-health"
    [[ ! -s "$peer/old.paired" ]] || say "$family pairing: device-registered"
    [[ ! -s "$peer/old.connected" ]] || say "$family pairing: authenticated-stream"
  fi
  if [[ "$entered" == false ]] && grep -Eq "^Test Case '.+' started" "$log"; then
    entered=true
    say "$family $phase: a test case started"
  fi
  [[ "$entered" == true ]] || say "$family $phase: before-test-entry"
  if [[ "$entered" == false ]] && [[ -e "$watchdog" || "$status" == 70 ]]; then startup_stalled=true; fi
  if [[ -e "$watchdog" ]]; then
    if grep -Fq "TEND_PAIR_STAGE case-passed" "$log"; then
      say "$family $phase: the 180-second watchdog fired after test completion"
    else
      say "$family $phase: the 180-second watchdog fired before test completion"
    fi
    return 1
  fi
  say "$family $phase: runner exited $status after $((SECONDS - started))s"
  [[ "$status" == 0 && "$alerted" == false ]]
}

warm_ios() {
  local spec
  spec=("$scratch/tests/Build/Products/"*.xctestrun)
  [[ ${#spec[@]} == 1 && -f "${spec[0]}" ]] || fail "no single pairing UI test configuration"
  if ! ui_test preflight "${spec[0]}" testRunnerReady "$scratch/warm.log"; then
    [[ "$startup_stalled" == true ]] || fail "$family UI runner startup failed before pairing"
    say "$family preflight: retrying once with a clean UI runner"
    sim terminate "$udid" "$runner_bundle" >/dev/null 2>&1 || true
    ui_test preflight "${spec[0]}" testRunnerReady "$scratch/warm.log" || fail "$family UI runner startup failed before pairing"
  fi
  grep -Fq 'TEND_PAIR_STAGE runner-ready' "$scratch/warm.log" || fail "$family runner readiness was not confirmed"
}

pair_ios() {
  peer=$scratch/$family
  local spec config
  spec=("$scratch/tests/Build/Products/"*.xctestrun)
  [[ ${#spec[@]} == 1 && -f "${spec[0]}" ]] || fail "no single pairing UI test configuration"
  config="$scratch/tests/Build/Products/$family-pair.xctestrun"
  cp "${spec[0]}" "$config"
  start_peer old
  "$scratch/mobile-ios" prepare "$config" "$peer/link" >"$scratch/prepare-test.log" 2>&1 ||
    fail "the pairing test environment was not written and verified"
  local passed=true
  ui_test pairing "$config" testAcceptOnePairing "$scratch/ui-test.log" || passed=false
  if [[ "$passed" == false && "$startup_stalled" == true && ! -s "$peer/old.health" ]]; then
    say "$family pairing: the UI runner never reached its test, so the offer is unused; retrying once"
    sim terminate "$udid" "$runner_bundle" >/dev/null 2>&1 || true
    passed=true
    ui_test pairing "$config" testAcceptOnePairing "$scratch/ui-test.log" || passed=false
  fi
  if [[ "$passed" == false ]]; then
    if [[ -s "$peer/old.connected" ]]; then
      fail "the old $family app authenticated but the UI test did not confirm Amber Grove"
    fi
    if grep -Fq 'TEND_PAIR_STAGE offer-dismissed' "$scratch/ui-test.log"; then
      local stopped="before relay health"
      if [[ -s "$peer/old.health" ]]; then stopped="before registration"; fi
      if [[ -s "$peer/old.paired" ]]; then stopped="before the board stream"; fi
      fail "$family pairing stopped $stopped after the offer closed"
    fi
    fail "the $family UI test did not accept the pairing or open an authenticated board stream"
  fi
  rm -f "$config"
  for marker in link-verified relay-ready app-backgrounded link-returned link-foreground offer-resumed offer-visible code-confirmed confirmed offer-dismissed original-board; do
    grep -Fq "TEND_PAIR_STAGE $marker" "$scratch/ui-test.log" || fail "the $family runner did not confirm $marker"
  done
  is_running "$pid" || fail "the old app restarted while accepting the pairing on $family"
  connected old
  say "the original $family board displayed Amber Grove"
}

begin_ios_boot() {
  family=$1
  local pair runtime type
  pair=$("$scratch/mobile-ios" pick "$scratch/runtimes.json" "$family") || fail "no simulator offers an $family"
  runtime=${pair% *} type=${pair#* }
  udid=$(sim create "tend-upgrade-$family-$(token 6)" "$type" "$runtime") || fail "the $family simulator was not made"
  [[ "$udid" =~ ^[A-Fa-f0-9-]{36}$ ]] || fail "no disposable simulator identifier"
  devices="$devices $udid"
  say "booting $family ($type on $runtime) as $udid"
  local started=$SECONDS
  (
    if ! sim bootstatus "$udid" -b >"$scratch/$family-boot.log" 2>&1; then
      say "$family boot failed after $((SECONDS - started))s"
      exit 1
    fi
    say "$family boot completed in $((SECONDS - started))s"
  ) &
  booting=$!
}

booted() {
  local result=0
  wait "$booting" || result=$?
  booting=""
  return "$result"
}

drop_simulator() {
  sim shutdown "$udid" >/dev/null 2>&1 || true
  sim delete "$udid" >/dev/null || fail "the $family simulator $udid was not deleted"
  devices=${devices/ $udid/}
}

await_ios_boot() {
  booted && return
  say "$family did not boot; retrying once on a fresh simulator"
  drop_simulator
  begin_ios_boot "$family"
  booted || fail "$family did not boot"
}

simulator_cpu() {
  local root
  root=$(pgrep -f "launchd_sim.*$udid" | sed -n '1p') || true
  [[ -n "$root" ]] || return 1
  ps -axo pid=,ppid=,pcpu= | awk -v root="$root" '
    { parent[$1] = $2; cpu[$1] = $3 }
    END {
      for (pid in cpu) {
        at = pid
        while (at != root && at > 1) at = parent[at]
        if (at == root) total += cpu[pid]
      }
      printf "%d\n", total
    }'
}

# Services a new simulator starts that pairing and upgrading Tend never use.
unused_services=(
  ModelCatalogAgent ScreenTimeAgent amsengagementd appstored assetsd assistantd
  biomed callintelligenced chronod finhealthd fitnesscoachingd fitnessintelligenced
  gamed generativeexperiencesd healthappd healthcontentd healthd healthrecordsd homed
  intelligencecontextd intelligenceflowd intelligenceplatformd intelligencetasksd
  itunescloudd itunesstored knowledgeconstructiond linkd mediaanalysisd mobileassetd
  modelcatalogd modelmanagerd newsd parsecd passd photoanalysisd remindd siriactionsd
  siriinferenced siriknowledged sirittsd spotlightknowledged suggestd tipsd translationd
  triald weatherd
)

# Ends as launchctl bootout does: 0 once stopped, 3 when no such service is loaded.
stop_service() {
  sim spawn "$udid" launchctl disable "system/com.apple.$1" || true
  sim spawn "$udid" launchctl bootout "system/com.apple.$1"
}

stop_unused_services() {
  local started=$SECONDS total=${#unused_services[@]} at=0 stopped=0 absent=0 name status one
  local -a failed=() batch=() pids=()
  while (( at < total )); do
    batch=("${unused_services[@]:at:6}") pids=()
    for name in "${batch[@]}"; do
      stop_service "$name" >/dev/null 2>&1 &
      pids+=("$!")
    done
    for one in "${!pids[@]}"; do
      status=0
      wait "${pids[one]}" || status=$?
      case "$status" in
        0) stopped=$((stopped + 1)) ;;
        3) absent=$((absent + 1)) ;;
        *) failed+=("${batch[one]} ($status)") ;;
      esac
    done
    at=$((at + 6))
  done
  say "$family unused services: $stopped of $total stopped, $absent not loaded, ${#failed[@]} failed in $((SECONDS - started))s${failed[*]:+: ${failed[*]}}"
}

busiest() { ps -axo pcpu=,comm= | sort -rn | sed -n '1,8p' | awk '{ cpu = $1; $1 = ""; sub(/^ *(.*\/)?/, ""); printf "%s%s %d%%", sep, $0, cpu; sep = ", " }'; }

# A new simulator reports that it booted, then keeps several cores busy with its
# first-boot work. UI tests started in the middle of that time out. A hosted Mac
# never goes idle, so a steady level well below the peak counts as settled too.
settle_ios() {
  local started=$SECONDS peak=0 busy before=-1 earlier=-1 sum
  while (( SECONDS - started < 120 )); do
    busy=$(simulator_cpu) || fail "the $family simulator's processes were not found"
    if (( busy > peak )); then peak=$busy; fi
    if (( earlier >= 0 )); then
      sum=$((busy + before + earlier))
      if (( busy < 50 && before < 50 && earlier < 50 )) ||
        { (( sum * 2 < peak * 3 )) && near "$busy" "$sum" && near "$before" "$sum" && near "$earlier" "$sum"; }; then
        say "$family settled at $busy% CPU in $((SECONDS - started))s, from a peak of $peak%"
        return
      fi
    fi
    earlier=$before before=$busy
    sleep 3
  done
  say "$family is still using $busy% CPU after $((SECONDS - started))s; testing anyway. Busiest: $(busiest)"
}
# Whether a reading is within a quarter of the mean of the three that add up to the sum.
near() { (( $1 * 12 >= $2 * 3 && $1 * 12 <= $2 * 5 )); }

run_ios_device() {
  family=$1
  stop_unused_services
  settle_ios
  warm_ios
  sim install "$udid" "$old" || fail "the old app did not install on $family"
  installed_app "$old_version" old
  launch_ios old
  pair_ios
  sim terminate "$udid" "$bundle" >/dev/null 2>&1 || is_gone "$pid" || fail "old app did not terminate"
  poll 30 is_gone "$pid" || fail "the old app did not stop on $family"
  stop_peer
  sim install "$udid" "$new" || fail "the new app did not install over the old one on $family"
  installed_app "$new_version" new
  start_peer new
  launch_ios new
  stop_peer
  sim terminate "$udid" "$bundle" >/dev/null
  drop_simulator
  say "passed on $family: $bundle $old_version updated in place to $new_version with its data kept"
}

prepare_ios() {
  make_scratch
  trap ios_cleanup EXIT
  trap 'exit 130' INT TERM
  if [[ -n "${TEND_IOS_UI_CACHE:-}" && -x "$TEND_IOS_UI_CACHE/mobile-ios" && ! -L "$TEND_IOS_UI_CACHE/mobile-ios" ]]; then
    cp "$TEND_IOS_UI_CACHE/mobile-ios" "$scratch/mobile-ios"
    say "reused cached simulator helper"
  else
    bounded 300 xcrun swiftc -O -o "$scratch/mobile-ios" "$here/mobile-ios.swift" >"$scratch/swiftc.log" 2>&1 || fail "the simulator helper did not build: $(tail -n 5 "$scratch/swiftc.log" | tr '\n' ' ')"
    if [[ -n "${TEND_IOS_UI_CACHE:-}" ]]; then
      mkdir -p "$TEND_IOS_UI_CACHE"
      cp "$scratch/mobile-ios" "$TEND_IOS_UI_CACHE/mobile-ios.tmp.$$"
      mv "$TEND_IOS_UI_CACHE/mobile-ios.tmp.$$" "$TEND_IOS_UI_CACHE/mobile-ios"
    fi
  fi
  if [[ -n "${TEND_IOS_UI_CACHE:-}" && -d "$TEND_IOS_UI_CACHE/Products" && ! -L "$TEND_IOS_UI_CACHE/Products" ]]; then
    local found=("$TEND_IOS_UI_CACHE/Products/"*.xctestrun)
    local runner="$TEND_IOS_UI_CACHE/Products/Debug-iphonesimulator/PairingTests-Runner.app"
    if [[ ${#found[@]} == 1 && -f "${found[0]}" && ! -L "${found[0]}" &&
          -x "$runner/PairingTests-Runner" && -x "$runner/PlugIns/PairingTests.xctest/PairingTests" ]]; then
      mkdir -p "$scratch/tests/Build"
      cp -a "$TEND_IOS_UI_CACHE/Products" "$scratch/tests/Build/Products"
      say "reused cached iOS UI runner"
    fi
  fi
  if [[ ! -d "$scratch/tests/Build/Products" && "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] && ! command -v xcodegen >/dev/null; then
    (umask "$tool_mask"; HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 brew install --formula xcodegen)
    command -v xcodegen >/dev/null || fail "XcodeGen is missing after installation"
  fi
  sim list runtimes --json >"$scratch/runtimes.json" || fail "the simulator's runtimes could not be listed"
}

build_ui_runner() {
  local spec built=false
  if [[ ! -d "$scratch/tests/Build/Products" ]]; then
    mkdir "$scratch/ui"
    cp "$here/pairing/"{Pairing.swift,PairingInput.swift,EntryTests.swift,project.yml} "$scratch/ui/"
    (cd "$scratch/ui" && xcodegen generate && xcodebuild -quiet -project PairingGate.xcodeproj -scheme PairingGate \
       -derivedDataPath "$scratch/tests" -destination 'generic/platform=iOS Simulator' ARCHS="$(uname -m)" build-for-testing) >"$scratch/build-ui.log" 2>&1 ||
       fail "the iOS UI tests did not build: $(tail -n 6 "$scratch/build-ui.log")"
    built=true
  fi
  spec=("$scratch/tests/Build/Products/"*.xctestrun)
  [[ ${#spec[@]} == 1 && -f "${spec[0]}" ]] || fail "no single pairing UI test configuration"
  "$scratch/mobile-ios" preflight "${spec[0]}" || fail "could not configure the UI runner"
  if [[ -n "${TEND_IOS_UI_CACHE:-}" && "$built" == true ]]; then
    mkdir -p "$TEND_IOS_UI_CACHE"
    rm -rf "$TEND_IOS_UI_CACHE/Products.tmp.$$"
    cp -a "$scratch/tests/Build/Products" "$TEND_IOS_UI_CACHE/Products.tmp.$$"
    rm -rf "$TEND_IOS_UI_CACHE/Products"
    mv "$TEND_IOS_UI_CACHE/Products.tmp.$$" "$TEND_IOS_UI_CACHE/Products"
  fi
}

run_ios() {
  local target mode=$1 first=true
  case "$mode" in
    prebuilt|build_apps) ;;
    *) refuse "choose prebuilt apps or build_apps" ;;
  esac
  local -a families=(iPhone iPad)
  if [[ -n "${TEND_IOS_FAMILY+x}" ]]; then
    case "$TEND_IOS_FAMILY" in
      iPhone|iPad) families=("$TEND_IOS_FAMILY") ;;
      *) refuse "TEND_IOS_FAMILY must be iPhone or iPad when set" ;;
    esac
  fi
  if [[ "$mode" == prebuilt ]]; then ios_preflight; fi
  prepare_ios
  for target in "${families[@]}"; do
    begin_ios_boot "$target"
    if [[ "$first" == true ]]; then
      build_ui_runner
      if [[ "$mode" == build_apps ]]; then
        build_apps
        ios_preflight
      fi
      first=false
    fi
    await_ios_boot
    run_ios_device "$target"
  done
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  run_ios prebuilt
fi
