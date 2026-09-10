/** Idempotent edits on Tauri's generated mobile projects. Shell owns tool invocation. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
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
  /* Tend's own Swift, compiled into the app target: the system edit menu
     the desk's selection verbs join on iPad (DK-06). The directory is the
     repo's, four levels up from native/tend-shell/gen/apple. */
  const ours = "      - path: ../../ios\n"
  if (!text.includes(ours)) text = insertOnce(text, patched, patched + ours)
  if (team && !text.includes("DEVELOPMENT_TEAM")) {
    const settings = `settings:\n  base:\n    DEVELOPMENT_TEAM: ${team}\n`
    text = text.includes("options:") ? text.replace("options:", () => settings + "options:") : text + "\n" + settings
  }
  return text
}

/**
 * The one call that starts the edit menu's observer, prepended to the
 * generated `main.swift` (DK-06). It goes at the TOP: top-level code in
 * `main.swift` runs in order and `UIApplicationMain` below it never
 * returns, so anything appended would never run. `start()` only registers a
 * notification observer, so running before the app does is exactly right.
 */
export function patchAppleMain(text: string) {
  const call = "TendEditMenuBootstrap.start()\n"
  if (text.includes(call)) return text
  const lines = text.split("\n")
  /* After the imports and the header comment — the first line that is
     neither, which is where the template's own top-level code begins. */
  const at = lines.findIndex((line) => {
    const word = line.trim()
    return word.length > 0 && !word.startsWith("import ") && !word.startsWith("//")
  })
  if (at < 0) drift("top-level code in main.swift")
  return [
    ...lines.slice(0, at),
    "// Tend: our selection verbs join the system edit menu (DK-06).",
    call.trimEnd(),
    "",
    ...lines.slice(at),
  ].join("\n")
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
    /* The generated entry point, wherever the template put it: one call
       starts the edit menu's observer. A template that no longer has a
       `main.swift` fails here rather than shipping an iPad with no verbs. */
    const sources = join(directory, "Sources")
    const main = readdirSync(sources, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(sources, entry.name, "main.swift"))
      .find((candidate) => existsSync(candidate))
    const entry: string = main ?? drift("a Sources/*/main.swift to start the edit menu from")
    writeFileSync(entry, patchAppleMain(readFileSync(entry, "utf8")))
  } else throw new Error("Expected android or apple")
  console.log(`gen-patch: ${platform} ok (${directory})`)
}
