#!/usr/bin/env bash
# The edits Tend re-applies on top of `tauri android init` / `tauri ios init`
# output. Every step is idempotent and fails loudly when Tauri's template no
# longer carries the line it anchors on — better a red build than a silent
# drift. Sourced by build-apk.sh and build-ios-sim.sh.
set -euo pipefail

# The Tend leaf on the app: `tauri android init` / `ios init` generate the
# template's own logo; `tauri icon` repaints every generated size from Tend's
# icon source. Idempotent (it just rewrites the same pixels); run after init.
gen_patch_icons() {
  local here="$1" tauri="$2"
  local source="$here/src-tauri/icons/icon-1024.png"
  [[ -f "$source" ]] || { echo "gen-patch: $source is missing — the Tend icon source moved; update gen-patch.sh" >&2; return 1; }
  (cd "$here/src-tauri" && "$tauri" icon "$source" >/dev/null)
  echo "gen-patch: icons ok (Tend leaf from $(basename "$source"))"
}

gen_patch_android() {
  local gradle="$1/app/build.gradle.kts"
  local activity="$1/app/src/main/java/dev/michiadas/tend/mobile/MainActivity.kt"
  [[ -f "$gradle" ]] || { echo "gen-patch: $gradle is missing — did 'tauri android init' run?" >&2; return 1; }
  [[ -f "$activity" ]] || { echo "gen-patch: $activity is missing — the tauri template moved; update gen-patch.sh" >&2; return 1; }
  /usr/bin/env python3 - "$gradle" "$activity" <<'PY'
import re, sys
path, activity_path = sys.argv[1:]
text = open(path).read()
# 1. Cleartext http everywhere (the gateway is plain http on the LAN / overlay):
#    the template says "false" in defaultConfig and "true" only for debug.
cleartext = 'manifestPlaceholders["usesCleartextTraffic"]'
if cleartext not in text:
    sys.exit(f"gen-patch: {path} no longer sets {cleartext} — the tauri template moved; update gen-patch.sh")
text = re.sub(r'(manifestPlaceholders\["usesCleartextTraffic"\] = )"false"', r'\1"true"', text)
# 2. Release signs with the Android debug keystore so the APK installs by file.
release = re.search(r'getByName\("release"\) \{\n', text)
if release is None:
    sys.exit(f"gen-patch: {path} has no getByName(\"release\") block — the tauri template moved; update gen-patch.sh")
signing = '            // Tend-signed: the Android debug keystore, so the APK installs by file.\n            signingConfig = signingConfigs.getByName("debug")\n'
if 'signingConfig = signingConfigs.getByName("debug")' not in text:
    text = text[:release.end()] + signing + text[release.end():]
open(path, "w").write(text)

# 3. Tend's launcher is dark regardless of Android's system theme. The
#    edge-to-edge helper follows the system theme, so a light-mode phone would
#    otherwise put dark status icons over Tend's dark page.
activity = open(activity_path).read()
window_compat = "import androidx.core.view.WindowCompat\n"
if window_compat not in activity:
    anchor = "import androidx.activity.enableEdgeToEdge\n"
    if activity.count(anchor) != 1:
        sys.exit(f"gen-patch: {activity_path} no longer imports enableEdgeToEdge once — the tauri template moved; update gen-patch.sh")
    activity = activity.replace(anchor, anchor + window_compat, 1)
light_icons = "    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false\n"
if light_icons not in activity:
    anchor = "    super.onCreate(savedInstanceState)\n"
    if activity.count(anchor) != 1:
        sys.exit(f"gen-patch: {activity_path} no longer calls super.onCreate once — the tauri template moved; update gen-patch.sh")
    activity = activity.replace(anchor, anchor + light_icons, 1)
open(activity_path, "w").write(activity)
print(f"gen-patch: android ok ({path}; light status icons in {activity_path})")
PY
}

gen_patch_apple() {
  local apple="$1" root="$2"
  local yml="$apple/project.yml"
  [[ -f "$yml" ]] || { echo "gen-patch: $yml is missing — did 'tauri ios init' run?" >&2; return 1; }
  # 1. Xcode's "Build Rust Code" phase runs `node tauri ios xcode-script` from
  #    gen/apple; hand it Tend's own @tauri-apps/cli (this app has no package.json).
  cat > "$apple/tauri" <<'SHIM'
#!/usr/bin/env node
// Xcode's "Build Rust Code" phase runs `node tauri ios xcode-script` from this
// directory; this hands it Tend's own @tauri-apps/cli (same shim as ../../tauri).
import "../../../../node_modules/@tauri-apps/cli/tauri.js"
SHIM
  # 2. App Transport Security opened for plain http, mirrored from
  #    src-tauri/Info.ios.plist (tauri merges that file only at build time; the
  #    yml keeps the generated project honest on its own).
  /usr/bin/env python3 - "$yml" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
if "NSAppTransportSecurity" in text:
    print(f"gen-patch: apple ok, ATS already present ({path})")
    sys.exit(0)
anchor = "        CFBundleVersion:"
at = text.find(anchor)
if at == -1:
    sys.exit(f"gen-patch: {path} has no info.properties CFBundleVersion line — the tauri template moved; update gen-patch.sh")
end = text.index("\n", at) + 1
block = (
    "        # The Mac's phone gateway is plain http (LAN / overlay); ATS must let it\n"
    "        # through. Mirrors ../../Info.ios.plist, which tauri merges at build time.\n"
    "        NSAppTransportSecurity:\n"
    "          NSAllowsArbitraryLoads: true\n"
    "          NSAllowsLocalNetworking: true\n"
    "        NSLocalNetworkUsageDescription: Tend talks to the Tend daemon on your Mac over the local network.\n"
)
open(path, "w").write(text[:end] + block + text[end:])
print(f"gen-patch: apple ok, ATS added ({path})")
PY
  # 3. The camera sentence iOS shows before the launcher may scan the QR.
  /usr/bin/env python3 - "$yml" <<'PY2'
import sys
path = sys.argv[1]
text = open(path).read()
if "NSCameraUsageDescription" in text:
    print(f"gen-patch: apple ok, camera sentence already present ({path})")
    sys.exit(0)
anchor = "        NSLocalNetworkUsageDescription:"
at = text.find(anchor)
if at == -1:
    sys.exit(f"gen-patch: {path} has no NSLocalNetworkUsageDescription line — run the ATS step first; update gen-patch.sh")
end = text.index("\n", at) + 1
block = "        NSCameraUsageDescription: Tend reads the pairing code your Mac shows.\n"
open(path, "w").write(text[:end] + block + text[end:])
print(f"gen-patch: apple ok, camera sentence added ({path})")
PY2
  # 4. Register the simulator-testable wrapper for the same iOS Opened event
  #    that devicectl's direct https payload uses on a physical device.
  /usr/bin/env python3 - "$yml" <<'PY3'
import sys
path = sys.argv[1]
text = open(path).read()
if "CFBundleURLTypes:" in text:
    print(f"gen-patch: apple ok, incoming URL scheme already present ({path})")
else:
    anchor = "        CFBundleVersion:"
    at = text.find(anchor)
    if at == -1:
        sys.exit(f"gen-patch: {path} has no info.properties CFBundleVersion line — the tauri template moved; update gen-patch.sh")
    end = text.index("\n", at) + 1
    block = (
        "        CFBundleURLTypes:\n"
        "          - CFBundleURLName: dev.michiadas.tend.mobile\n"
        "            CFBundleURLSchemes: [tend]\n"
    )
    open(path, "w").write(text[:end] + block + text[end:])
    print(f"gen-patch: apple ok, incoming URL scheme added ({path})")
PY3
  # 5. Externals holds one Rust archive per build configuration. XcodeGen must
  #    show that directory without copying every archive into the app bundle;
  #    otherwise a device build followed by a simulator build produces two
  #    resources with the same libapp.a output path.
  /usr/bin/env python3 - "$yml" <<'PY4'
import sys
path = sys.argv[1]
text = open(path).read()
patched = "      - path: Externals\n        buildPhase: none\n"
if patched in text:
    print(f"gen-patch: apple ok, Rust externals excluded from copy phases ({path})")
    sys.exit(0)
anchor = "      - path: Externals\n"
if text.count(anchor) != 1:
    sys.exit(f"gen-patch: {path} no longer has one Externals source entry — the tauri template moved; update gen-patch.sh")
open(path, "w").write(text.replace(anchor, patched, 1))
print(f"gen-patch: apple ok, Rust externals excluded from copy phases ({path})")
PY4
  # 6. Regenerate the xcodeproj from the patched spec.
  # Signing survives regeneration: bake the personal team into the project
  # whenever the environment carries it (env.sh does).
  if [ -n "${APPLE_DEVELOPMENT_TEAM:-}" ] && ! grep -q "DEVELOPMENT_TEAM" "$yml"; then
    /opt/homebrew/bin/python3 - "$yml" "$APPLE_DEVELOPMENT_TEAM" <<'PY'
import sys
path, team = sys.argv[1], sys.argv[2]
s = open(path).read()
needle = "settingGroups:"
if "DEVELOPMENT_TEAM" not in s:
    if "options:" in s:
        s = s.replace("options:", f"settings:\n  base:\n    DEVELOPMENT_TEAM: {team}\noptions:", 1)
    else:
        s += f"\nsettings:\n  base:\n    DEVELOPMENT_TEAM: {team}\n"
    open(path, "w").write(s)
PY
  fi
  (cd "$apple" && xcodegen generate --spec project.yml --quiet)
}
