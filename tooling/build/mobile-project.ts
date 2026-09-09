/** Idempotent edits on Tauri's generated mobile projects. Shell owns tool invocation. */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const drift = (anchor: string): never => {
  throw new Error(`gen-patch: expected ${anchor} — the Tauri template moved; update mobile-project.ts`)
}
const insertOnce = (text: string, anchor: string, replacement: string) => {
  if (text.split(anchor).length !== 2) drift(`exactly one ${anchor.trim()}`)
  return text.replace(anchor, () => replacement)
}
const afterLine = (text: string, anchor: string, block: string) => {
  const at = text.indexOf(anchor)
  const end = text.indexOf("\n", at)
  if (at < 0 || end < 0) drift(`${anchor.trim()} line`)
  return text.slice(0, end + 1) + block + text.slice(end + 1)
}

export function patchAndroid(gradle: string, activity: string, signingMode: "debug" | "unsigned" = "debug") {
  if (signingMode !== "debug" && signingMode !== "unsigned") throw new Error("gen-patch: Android signing mode must be debug or unsigned")
  const cleartext = 'manifestPlaceholders["usesCleartextTraffic"]'
  if (!gradle.includes(cleartext)) drift(cleartext)
  gradle = gradle.replace(/(manifestPlaceholders\["usesCleartextTraffic"\] = )"false"/g, '$1"true"')
  const release = /getByName\("release"\) \{\n/.exec(gradle)
  if (!release) return drift('getByName("release") block')
  const signing = '            // Tend-signed: the Android debug keystore, so the APK installs by file.\n            signingConfig = signingConfigs.getByName("debug")\n'
  if (signingMode === "unsigned") gradle = gradle.replaceAll(signing, "")
  else if (!gradle.includes('signingConfig = signingConfigs.getByName("debug")')) {
    const end = release.index + release[0].length
    gradle = gradle.slice(0, end) + signing + gradle.slice(end)
  }
  const compat = "import androidx.core.view.WindowCompat\n"
  if (!activity.includes(compat)) {
    const anchor = "import androidx.activity.enableEdgeToEdge\n"
    activity = insertOnce(activity, anchor, anchor + compat)
  }
  const lightIcons = "    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false\n"
  if (!activity.includes(lightIcons)) {
    const anchor = "    super.onCreate(savedInstanceState)\n"
    activity = insertOnce(activity, anchor, anchor + lightIcons)
  }
  return { gradle, activity }
}

export function patchApple(text: string, team?: string) {
  if (!text.includes("NSAppTransportSecurity")) {
    text = afterLine(text, "        CFBundleVersion:",
      "        # The Mac's phone gateway is plain http (LAN / overlay); ATS must let it\n" +
      "        # through. Mirrors ../../Info.ios.plist, which tauri merges at build time.\n" +
      "        NSAppTransportSecurity:\n" +
      "          NSAllowsArbitraryLoads: true\n" +
      "          NSAllowsLocalNetworking: true\n" +
      "        NSLocalNetworkUsageDescription: Tend talks to the Tend daemon on your Mac over the local network.\n")
  }
  if (!text.includes("NSCameraUsageDescription")) {
    text = afterLine(text, "        NSLocalNetworkUsageDescription:",
      "        NSCameraUsageDescription: Tend reads the pairing code your Mac shows.\n")
  }
  if (!text.includes("CFBundleURLTypes:")) {
    text = afterLine(text, "        CFBundleVersion:",
      "        CFBundleURLTypes:\n" +
      "          - CFBundleURLName: dev.michiadas.tend.mobile\n" +
      "            CFBundleURLSchemes: [tend]\n")
  }
  const externals = "      - path: Externals\n"
  const patched = externals + "        buildPhase: none\n"
  if (!text.includes(patched)) text = insertOnce(text, externals, patched)
  if (team && !text.includes("DEVELOPMENT_TEAM")) {
    const settings = `settings:\n  base:\n    DEVELOPMENT_TEAM: ${team}\n`
    text = text.includes("options:") ? text.replace("options:", () => settings + "options:") : text + "\n" + settings
  }
  return text
}

if (import.meta.main) {
  const [platform, directory, signingMode = "debug"] = Bun.argv.slice(2)
  if (!directory) throw new Error("Usage: bun mobile-project.ts android|apple <generated-directory> [debug|unsigned]")
  if (platform === "android") {
    const gradle = join(directory, "app/build.gradle.kts")
    const activity = join(directory, "app/src/main/java/dev/michiadas/tend/mobile/MainActivity.kt")
    if (signingMode !== "debug" && signingMode !== "unsigned") throw new Error("gen-patch: Android signing mode must be debug or unsigned")
    const patched = patchAndroid(readFileSync(gradle, "utf8"), readFileSync(activity, "utf8"), signingMode)
    writeFileSync(gradle, patched.gradle)
    writeFileSync(activity, patched.activity)
  } else if (platform === "apple") {
    const project = join(directory, "project.yml")
    const patched = patchApple(readFileSync(project, "utf8"), process.env.APPLE_DEVELOPMENT_TEAM)
    writeFileSync(project, patched)
    writeFileSync(join(directory, "tauri"), '#!/usr/bin/env node\nimport "../../../../node_modules/@tauri-apps/cli/tauri.js"\n')
  } else throw new Error("Expected android or apple")
  console.log(`gen-patch: ${platform} ok (${directory})`)
}
