#!/bin/bash
set -euo pipefail
umask 077

usage="usage: bash tooling/release/mobile-upgrade.sh android|ios <absolute old APK or simulator .app> <absolute new APK or simulator .app> <old version> <new version>"
here=$(cd "$(dirname "$0")" && pwd)

refuse() { printf 'mobile-upgrade refused: %s\n' "$*" >&2; exit 2; }
fail() { printf 'mobile-upgrade failed: %s\n' "$*" >&2; exit 1; }
say() { printf 'mobile-upgrade: %s\n' "$*"; }

[[ $# -eq 5 ]] || refuse "$usage"
platform=$1 old=$2 new=$3 old_version=$4 new_version=$5
[[ "$platform" == android || "$platform" == ios ]] || refuse "$usage"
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

scratch=""
make_scratch() {
  scratch=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/tend-mobile-upgrade.XXXXXXXX")
}
drop_scratch() {
  if [[ -n "$scratch" && -d "$scratch" && "$(basename "$scratch")" == tend-mobile-upgrade.* ]]; then rm -rf -- "$scratch"; fi
}

bounded() {
  local limit=$1 status=0 job watch
  shift
  "$@" &
  job=$!
  (sleep "$limit"; kill -TERM "$job") >/dev/null 2>&1 &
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

sha256_of() {
  if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1
}

token() { od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'; }

heading='Pair this [A-Za-z]+ with Tend'

# ---------------------------------------------------------------- Android

badging_of() {
  local found
  found=$("$tools/aapt2" dump badging "$1") || refuse "$1 is not an APK aapt2 can read"
  printf '%s\n' "$found"
}
package_field() { sed -n "s/^package:.* $2='\([^']*\)'.*/\1/p" <<<"$1"; }
certificates_of() {
  "$tools/apksigner" verify --print-certs "$1" | sed -n 's/^Signer #[0-9]* certificate SHA-256 digest: //p' | sort
}

android_preflight() {
  [[ -n "${ANDROID_HOME:-}" && -d "${ANDROID_HOME:-}" ]] || refuse "ANDROID_HOME must name the Android SDK"
  sdk=$ANDROID_HOME tools=$ANDROID_HOME/build-tools/35.0.0
  emulator=$sdk/emulator/emulator adb=$sdk/platform-tools/adb
  for one in "$tools/aapt2:build-tools;35.0.0" "$tools/apksigner:build-tools;35.0.0" "$emulator:emulator" "$adb:platform-tools"; do
    [[ -x "${one%%:*}" ]] || refuse "${one%%:*} is missing: install ${one#*:}"
  done
  for build in "$old" "$new"; do [[ -f "$build" && ! -L "$build" ]] || refuse "$build is not an APK file"; done

  local was now
  was=$(badging_of "$old") now=$(badging_of "$new")
  package=$(package_field "$was" name)
  [[ "$package" =~ ^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$ ]] || refuse "the old build names no package"
  [[ "$(package_field "$now" name)" == "$package" ]] || refuse "the new build is $(package_field "$now" name), not $package"
  [[ "$(package_field "$was" versionName)" == "$old_version" ]] || refuse "the old build says it is $(package_field "$was" versionName), not $old_version"
  [[ "$(package_field "$now" versionName)" == "$new_version" ]] || refuse "the new build says it is $(package_field "$now" versionName), not $new_version"
  old_code=$(package_field "$was" versionCode) new_code=$(package_field "$now" versionCode)
  [[ "$old_code" =~ ^[1-9][0-9]{0,9}$ && "$new_code" =~ ^[1-9][0-9]{0,9}$ ]] || refuse "a build has no version code"
  (( new_code > old_code )) || refuse "the new version code $new_code is not above the old $old_code"
  local which badging abis
  for which in old new; do
    if [[ $which == old ]]; then badging=$was; else badging=$now; fi
    abis=$(sed -n 's/^native-code: //p' <<<"$badging")
    [[ "$abis" == *"'arm64-v8a'"* && "$abis" == *"'x86_64'"* ]] || refuse "the $which build is not universal: it carries ${abis:-no native code}, and needs both arm64-v8a and x86_64"
  done
  old_activity=$(sed -n "s/^launchable-activity: name='\([^']*\)'.*/\1/p" <<<"$was")
  new_activity=$(sed -n "s/^launchable-activity: name='\([^']*\)'.*/\1/p" <<<"$now")
  [[ -n "$old_activity" && -n "$new_activity" ]] || refuse "a build has no launcher activity"
  local signed_old signed_new
  signed_old=$(certificates_of "$old") signed_new=$(certificates_of "$new")
  [[ -n "$signed_old" && "$signed_old" == "$signed_new" ]] || refuse "the two builds are not signed by the same certificate"

  case "$(uname -m)" in
    x86_64 | amd64) abi=x86_64 arch=x86_64 ;;
    arm64 | aarch64) abi=arm64-v8a arch=arm64 ;;
    *) refuse "no Android system image runs on $(uname -m)" ;;
  esac
  [[ -f "$sdk/system-images/android-35/google_apis/$abi/system.img" ]] || refuse "install system-images;android-35;google_apis;$abi"
  if [[ "$(uname -s)" == Linux ]]; then
    [[ -r /dev/kvm && -w /dev/kvm ]] || refuse "the emulator needs read and write access to /dev/kvm"
  fi
}

is_port_free() { ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

emulator_pid=""
avd=""
adb_server=""
android_cleanup() {
  local status=$?
  set +e
  if [[ -n "$avd" ]]; then
    [[ -n "$emulator_pid" ]] && kill -TERM "$emulator_pid" >/dev/null 2>&1
    pkill -TERM -f -- "-avd $avd" >/dev/null 2>&1
    local waited=0
    while pgrep -f -- "-avd $avd" >/dev/null 2>&1 && (( waited < 30 )); do sleep 1; waited=$((waited + 1)); done
    pkill -KILL -f -- "-avd $avd" >/dev/null 2>&1
  fi
  if [[ -n "$adb_server" ]]; then bounded 20 "$adb" kill-server >/dev/null 2>&1; fi
  drop_scratch
  exit "$status"
}

on_device() { bounded 120 "$adb" -s "$serial" "$@" | tr -d '\r'; }
is_alive() { [[ -n "$emulator_pid" ]] && kill -0 "$emulator_pid" 2>/dev/null; }
is_booted() {
  is_alive || fail "the emulator exited before it booted: $(tail -n 5 "$scratch/emulator.log" | tr '\n' ' ')"
  [[ "$(on_device shell getprop sys.boot_completed 2>/dev/null)" == 1 ]] && on_device shell pm path android >/dev/null 2>&1
}
is_root() { is_alive && [[ "$(on_device shell id -u 2>/dev/null)" == 0 ]]; }
ensure_owned() {
  is_alive || fail "the emulator exited"
  [[ "$(on_device shell getprop ro.boot.qemu.avd_name)" == "$avd" ]] || fail "$serial is not the emulator this run started"
}

state_of() {
  local dump
  dump=$(on_device shell dumpsys package "$package")
  pick() { sed -n "s/^ *$1=//p" <<<"$dump" | sed -n '1p'; }
  state_code=$(pick versionCode | cut -d' ' -f1)
  state_name=$(pick versionName)
  state_first=$(pick firstInstallTime)
  state_updated=$(pick lastUpdateTime)
  state_data=/data/user/0/$package
  state_uid=$(on_device shell stat -c %u "$state_data")
  [[ "$state_uid" =~ ^[0-9]+$ && "$state_uid" -ge 10000 ]] || fail "$package has no data folder owned by its Android app user"
  state_apk=$(on_device shell pm path "$package")
  [[ "$state_apk" =~ ^package:(/data/app/[~A-Za-z0-9._/=+-]+/base\.apk)$ ]] || fail "$package is not installed as one base APK: $state_apk"
  state_apk=${BASH_REMATCH[1]}
  state_bytes=$(on_device shell sha256sum "$state_apk" | cut -d' ' -f1)
  state_inode=$(on_device shell stat -c %i "$state_data")
  state_entries=$(on_device shell ls -1 "$state_data" | grep -vxE 'cache|code_cache' || true)
}

expect_installed() {
  local apk=$1 version=$2 code=$3
  state_of
  [[ "$state_name" == "$version" && "$state_code" == "$code" ]] || fail "the emulator holds $package $state_name ($state_code), not $version ($code)"
  [[ "$state_bytes" == "$(sha256_of "$apk")" ]] || fail "the installed APK's bytes are not $apk"
}

ui_says_ready() {
  on_device shell uiautomator dump /data/local/tmp/tend-upgrade-ui.xml >/dev/null 2>&1 || return 1
  on_device exec-out cat /data/local/tmp/tend-upgrade-ui.xml >"$scratch/ui.xml" 2>/dev/null || return 1
  local ours
  ours=$(tr '>' '\n' <"$scratch/ui.xml" | grep -F "package=\"$package\"" || true)
  grep -qE "(text|content-desc)=\"$heading\"" <<<"$ours" && grep -qF 'class="android.widget.EditText"' <<<"$ours"
}

ui_texts() {
  grep -oE '(text|content-desc)="[^"]+"' "$scratch/ui.xml" 2>/dev/null | sed -E 's/^[a-z-]+="//; s/"$//' | tr '\n' '|' || true
}

launch_android() {
  local activity=$1 which=$2 started pid
  ensure_owned
  started=$(on_device shell am start -W -n "$package/$activity")
  [[ "$started" == *"Status: ok"* ]] || fail "the $which app did not start: $started"
  poll 120 ui_says_ready || fail "the $which app never showed its pairing page; the screen said: $(ui_texts)"
  pid=$(on_device shell pidof "$package")
  [[ "$pid" =~ ^[0-9]+$ ]] || fail "the $which app is not running after its page showed"
  [[ "$(on_device shell dumpsys window | grep -E 'mCurrentFocus=')" == *"$package"* ]] || fail "the $which app is not the focused window"
  ui_says_ready || fail "the $which app's pairing page went away"
  [[ "$(on_device shell pidof "$package")" == "$pid" ]] || fail "the $which app restarted while its page showed"
  say "the $which app shows its pairing page in process $pid"
}

is_stopped() { [[ -z "$(on_device shell pidof "$package" || true)" ]]; }

run_android() {
  android_preflight
  make_scratch
  trap android_cleanup EXIT
  trap 'exit 130' INT TERM
  unset ANDROID_SERIAL
  local port
  export ANDROID_SDK_ROOT=$sdk ANDROID_AVD_HOME=$scratch/avd ANDROID_USER_HOME=$scratch/user ANDROID_EMULATOR_HOME=$scratch/user
  for port in $(seq 20000 37 29999); do is_port_free "$port" && break; done
  export ANDROID_ADB_SERVER_PORT=$port
  adb_server=$port
  port=""
  local candidate
  for candidate in $(seq 5554 2 5584); do
    if is_port_free "$candidate" && is_port_free $((candidate + 1)); then port=$candidate; break; fi
  done
  [[ -n "$port" ]] || fail "no free emulator port between 5554 and 5585"
  serial=emulator-$port
  avd=tend-upgrade-$(token 6)
  mkdir -p "$ANDROID_AVD_HOME/$avd.avd" "$ANDROID_USER_HOME"
  printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$ANDROID_AVD_HOME/$avd.avd" >"$ANDROID_AVD_HOME/$avd.ini"
  cat >"$ANDROID_AVD_HOME/$avd.avd/config.ini" <<EOF
AvdId=$avd
avd.ini.displayname=$avd
abi.type=$abi
hw.cpu.arch=$arch
image.sysdir.1=system-images/android-35/google_apis/$abi/
tag.id=google_apis
target=android-35
hw.ramSize=3072
disk.dataPartition.size=6G
hw.lcd.width=1080
hw.lcd.height=2400
hw.lcd.density=420
hw.keyboard=yes
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
hw.camera.back=none
hw.camera.front=none
hw.audioInput=no
hw.audioOutput=no
fastboot.forceColdBoot=yes
PlayStore.enabled=false
EOF

  say "starting $avd as $serial (Android 35, $abi)"
  "$emulator" -avd "$avd" -port "$port" -no-window -no-audio -no-boot-anim -no-snapshot -wipe-data -gpu swiftshader_indirect -accel on >"$scratch/emulator.log" 2>&1 &
  emulator_pid=$!
  poll 420 is_booted || fail "the emulator did not boot within 420 seconds"
  ensure_owned
  on_device root >/dev/null 2>&1 || true
  poll 60 is_root || fail "the emulator refused root: use a google_apis image"
  poll 120 is_booted || fail "the emulator did not come back after root"
  ensure_owned
  on_device shell svc power stayon true >/dev/null
  on_device shell input keyevent KEYCODE_WAKEUP >/dev/null
  on_device shell wm dismiss-keyguard >/dev/null
  for scale in window_animation_scale transition_animation_scale animator_duration_scale; do on_device shell settings put global "$scale" 0 >/dev/null; done

  local installed
  installed=$(on_device install --no-streaming "$old")
  [[ "$installed" == *Success* ]] || fail "the old app did not install: $installed"
  expect_installed "$old" "$old_version" "$old_code"
  launch_android "$old_activity" old

  local sentinel was_first was_updated was_data was_uid was_inode was_entries
  sentinel=$(token 16)
  on_device shell "mkdir -p '$state_data/files' && printf %s '$sentinel' > '$state_data/files/tend-upgrade-sentinel' && chown $state_uid:$state_uid '$state_data/files' '$state_data/files/tend-upgrade-sentinel' && restorecon -R '$state_data/files'" >/dev/null
  state_of
  was_first=$state_first was_updated=$state_updated was_data=$state_data was_uid=$state_uid was_inode=$state_inode was_entries=$state_entries
  [[ "$(on_device shell cat "$was_data/files/tend-upgrade-sentinel")" == "$sentinel" ]] || fail "the sentinel was not written into the old app's data"
  say "the old app's data holds a sentinel beside: $(tr '\n' ' ' <<<"$was_entries")"

  on_device shell am force-stop "$package" >/dev/null
  poll 30 is_stopped || fail "the old app did not stop"
  ensure_owned
  installed=$(on_device install -r --no-streaming "$new")
  [[ "$installed" == *Success* ]] || fail "the new app did not install over the old one: $installed"
  expect_installed "$new" "$new_version" "$new_code"
  [[ "$state_first" == "$was_first" ]] || fail "the first install time moved from $was_first to $state_first: the app was reinstalled, not updated"
  [[ "$state_updated" != "$was_updated" ]] || fail "the last update time did not move from $was_updated"
  [[ "$state_data" == "$was_data" && "$state_uid" == "$was_uid" && "$state_inode" == "$was_inode" ]] || fail "the app's data folder or user changed across the update"
  local entry
  while IFS= read -r entry; do
    [[ -z "$entry" ]] || grep -qxF "$entry" <<<"$state_entries" || fail "$entry was lost from the app's data across the update"
  done <<<"$was_entries"
  launch_android "$new_activity" new
  [[ "$(on_device shell cat "$was_data/files/tend-upgrade-sentinel")" == "$sentinel" ]] || fail "the new app's first start lost the old app's data"
  say "passed: $package $old_version ($old_code) updated in place to $new_version ($new_code) with its data, user and signature kept"
}

# ---------------------------------------------------------------- iOS

plist() { plutil -extract "$2" "$3" -o - "$1/Info.plist" 2>/dev/null; }

ios_preflight() {
  [[ "$(uname -s)" == Darwin ]] || refuse "the iOS simulator needs macOS"
  local build which
  for build in "$old" "$new"; do [[ -d "$build" && ! -L "$build" && -f "$build/Info.plist" ]] || refuse "$build is not an app with an Info.plist"; done
  bundle=$(plist "$old" CFBundleIdentifier raw || true)
  [[ "$bundle" =~ ^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$ ]] || refuse "the old build names no bundle identifier"
  [[ "$(plist "$new" CFBundleIdentifier raw || true)" == "$bundle" ]] || refuse "the new build is $(plist "$new" CFBundleIdentifier raw || true), not $bundle"
  for which in old new; do
    if [[ $which == old ]]; then build=$old version=$old_version; else build=$new version=$new_version; fi
    [[ "$(plist "$build" CFBundleShortVersionString raw || true)" == "$version" ]] || refuse "the $which build says it is $(plist "$build" CFBundleShortVersionString raw || true), not $version"
    [[ "$(plist "$build" CFBundleSupportedPlatforms json || true)" == *'"iPhoneSimulator"'* ]] || refuse "the $which build is not made for the iOS simulator"
    [[ "$(plist "$build" UIDeviceFamily json | tr -d ' \n' || true)" =~ ^\[(1,2|2,1)\]$ ]] || refuse "the $which build does not run on both iPhone and iPad"
    [[ -f "$build/$(plist "$build" CFBundleExecutable raw || true)" ]] || refuse "the $which build has no executable"
  done
  executable=$(plist "$new" CFBundleExecutable raw)
  command -v xcrun >/dev/null || refuse "xcrun is missing: install Xcode"
}

devices=""
ios_cleanup() {
  local status=$?
  set +e
  if [[ -n "$devices" ]]; then
    bounded 120 xcrun simctl --set "$scratch/devices" shutdown all >/dev/null 2>&1
    bounded 120 xcrun simctl --set "$scratch/devices" delete all >/dev/null 2>&1
  fi
  drop_scratch
  exit "$status"
}

sim() { bounded 300 xcrun simctl --set "$scratch/devices" "$@"; }

page_reads() {
  sim io "$udid" screenshot --type=png "$scratch/screen.png" >/dev/null 2>&1 || return 1
  "$scratch/mobile-ios" read "$scratch/screen.png" >"$scratch/screen.txt" 2>/dev/null || return 1
  tr '\n' ' ' <"$scratch/screen.txt" | grep -qE "$heading"
}

is_running() { [[ "$(ps -o comm= -p "$1" 2>/dev/null)" == */"$executable" ]]; }
is_gone() { ! kill -0 "$1" 2>/dev/null; }

installed_app() {
  local app
  app=$(sim get_app_container "$udid" "$bundle" app)
  [[ "$(plist "$app" CFBundleShortVersionString raw)" == "$1" ]] || fail "$family holds $bundle $(plist "$app" CFBundleShortVersionString raw), not $1"
  installed_executable=$app/$(plist "$app" CFBundleExecutable raw)
}

launch_ios() {
  local which=$1 launched
  launched=$(sim launch "$udid" "$bundle")
  [[ "$launched" =~ ^$bundle:\ ([0-9]+)$ ]] || fail "the $which app did not launch on $family: $launched"
  pid=${BASH_REMATCH[1]}
  poll 180 page_reads || fail "the $which app never showed its pairing page on $family; the screen said: $(tr '\n' ' ' <"$scratch/screen.txt" 2>/dev/null)"
  is_running "$pid" || fail "the $which app is not running on $family after its page showed"
  page_reads || fail "the $which app's pairing page went away on $family"
  is_running "$pid" || fail "the $which app stopped on $family while its page showed"
  say "the $which app shows its pairing page on $family in process $pid"
}

run_ios_device() {
  family=$1
  local pair runtime type data sentinel
  pair=$("$scratch/mobile-ios" pick "$scratch/runtimes.json" "$family") || fail "no simulator offers an $family"
  runtime=${pair% *} type=${pair#* }
  udid=$(sim create "tend-upgrade-$family" "$type" "$runtime") || fail "the $family simulator was not made"
  devices="$devices $udid"
  say "booting $family ($type on $runtime) as $udid"
  sim boot "$udid" >/dev/null
  sim bootstatus "$udid" -b >/dev/null || fail "$family did not boot"

  sim install "$udid" "$old" || fail "the old app did not install on $family"
  installed_app "$old_version"
  launch_ios old
  data=$(sim get_app_container "$udid" "$bundle" data)
  [[ -d "$data" ]] || fail "the old app has no data container on $family"
  sentinel=$(token 16)
  mkdir -p "$data/Library"
  printf '%s' "$sentinel" >"$data/Library/tend-upgrade-sentinel"
  sim terminate "$udid" "$bundle" >/dev/null
  poll 30 is_gone "$pid" || fail "the old app did not stop on $family"

  sim install "$udid" "$new" || fail "the new app did not install over the old one on $family"
  installed_app "$new_version"
  [[ "$(sha256_of "$installed_executable")" == "$(sha256_of "$new/$executable")" ]] || fail "the installed executable on $family is not the new build's"
  data=$(sim get_app_container "$udid" "$bundle" data)
  [[ "$(cat "$data/Library/tend-upgrade-sentinel" 2>/dev/null)" == "$sentinel" ]] || fail "the old app's data did not survive the update on $family"
  launch_ios new
  [[ "$(cat "$data/Library/tend-upgrade-sentinel" 2>/dev/null)" == "$sentinel" ]] || fail "the new app's first start lost the old app's data on $family"
  sim terminate "$udid" "$bundle" >/dev/null
  sim shutdown "$udid" >/dev/null
  sim delete "$udid" >/dev/null
  devices=${devices/ $udid/}
  say "passed on $family: $bundle $old_version updated in place to $new_version with its data kept"
}

run_ios() {
  ios_preflight
  make_scratch
  trap ios_cleanup EXIT
  trap 'exit 130' INT TERM
  bounded 300 xcrun swiftc -O -o "$scratch/mobile-ios" "$here/mobile-ios.swift" >"$scratch/swiftc.log" 2>&1 || fail "the simulator helper did not build: $(tail -n 5 "$scratch/swiftc.log" | tr '\n' ' ')"
  mkdir "$scratch/devices"
  sim list runtimes --json >"$scratch/runtimes.json" || fail "the simulator's runtimes could not be listed"
  run_ios_device iPhone
  run_ios_device iPad
}

if [[ "$platform" == android ]]; then run_android; else run_ios; fi
