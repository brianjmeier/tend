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

/* Edge to edge, Android's WebView reports only the display cutout through
   env(safe-area-inset-*): in landscape the page sat under the status bar and
   the gesture handle. The activity publishes the bars and the cutout, in CSS
   pixels, as `TendSystemBars.insets()`; phone-page-viewport.ts reads them. */
const SYSTEM_BARS_IMPORTS = [
  "import android.view.View",
  "import android.webkit.JavascriptInterface",
  "import android.webkit.WebView",
  "import androidx.core.view.ViewCompat",
  "import androidx.core.view.WindowInsetsCompat",
  "",
].join("\n")
const SYSTEM_BARS_HOOK = [
  "  override fun onWebViewCreate(webView: WebView) {",
  '    webView.addJavascriptInterface(TendSystemBars(webView), "TendSystemBars")',
  "  }",
  "",
  "",
].join("\n")
const SYSTEM_BARS_BRIDGE = [
  "class TendSystemBars(private val view: View) {",
  "  @JavascriptInterface",
  "  fun insets(): String {",
  '    val insets = ViewCompat.getRootWindowInsets(view) ?: return "null"',
  "    val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())",
  "    val density = view.resources.displayMetrics.density",
  '    return "{\\"top\\":${bars.top / density},\\"right\\":${bars.right / density},\\"bottom\\":${bars.bottom / density},\\"left\\":${bars.left / density}}"',
  "  }",
  "}",
  "",
].join("\n")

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
  if (!activity.includes("enableEdgeToEdge()")) drift("enableEdgeToEdge()")
  /* The launcher and the app follow the system appearance, and so does
     enableEdgeToEdge's status-bar style. A project patched while the
     launcher was dark-only still forces white icons; drop that line. */
  activity = activity.replace("    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false\n", "")
  if (!activity.includes(SYSTEM_BARS_BRIDGE)) {
    const edgeToEdge = "import androidx.activity.enableEdgeToEdge\n"
    activity = insertOnce(activity, edgeToEdge, SYSTEM_BARS_IMPORTS + edgeToEdge)
    const opening = "class MainActivity : TauriActivity() {\n"
    activity = insertOnce(activity, opening, opening + SYSTEM_BARS_HOOK)
    activity = `${activity.trimEnd()}\n\n${SYSTEM_BARS_BRIDGE}`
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

/** Tauri 2.11's Objective-C++ entry point cannot name a Swift class directly. */
export function patchAppleMainMm(text: string) {
  const startup = "ffi::start_app();"
  const declaration = 'extern "C" void tend_edit_menu_bootstrap_start(void);\n'
  /* Both known Tauri entries have only startup in main: the current void
     call followed by return 0, or the earlier return-style call. */
  const main = /^(int main\s*\([^)]*\)\s*\{\n)([ \t]*)(tend_edit_menu_bootstrap_start\(\);\n\2)?((?:ffi::start_app\(\);\n\2return 0;|return ffi::start_app\(\);)\n\})$/gm
  const matches = [...text.matchAll(main)]
  if (matches.length !== 1 || text.split(startup).length !== 2 ||
      [...text.matchAll(/^int main\s*\(/gm)].length !== 1) {
    drift("one known main.mm template with one ffi::start_app() call")
  }
  const match = matches[0]!
  const alreadyPatched = Boolean(match[3])
  const declarations = text.split(declaration).length - 1
  const calls = text.split("tend_edit_menu_bootstrap_start();").length - 1
  if (alreadyPatched) {
    if (declarations !== 1 || calls !== 1) drift("one Tend edit menu bootstrap before ffi::start_app() in main.mm")
    return text
  }
  if (declarations !== 0 || calls !== 0) drift("unpatched edit menu bootstrap in main.mm")
  const replacement = `${declaration}\n${match[1]}${match[2]}tend_edit_menu_bootstrap_start();\n${match[2]}${match[4]}`
  return text.slice(0, match.index) + replacement + text.slice(match.index! + match[0].length)
}

export function findAppleMain(directory: string) {
  const sources = join(directory, "Sources")
  const candidates = readdirSync(sources, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => ["main.swift", "main.mm"].map((name) => join(sources, entry.name, name)))
    .filter((candidate) => existsSync(candidate))
  if (candidates.length !== 1) drift("exactly one Sources/*/main.swift or main.mm")
  return candidates[0]!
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
    const entry = findAppleMain(directory)
    const original = readFileSync(entry, "utf8")
    const patchedMain = entry.endsWith(".mm") ? patchAppleMainMm(original) : patchAppleMain(original)
    writeFileSync(project, patched)
    writeFileSync(join(directory, "tauri"), '#!/usr/bin/env node\nimport "../../../../node_modules/@tauri-apps/cli/tauri.js"\n')
    writeFileSync(entry, patchedMain)
  } else throw new Error("Expected android or apple")
  console.log(`gen-patch: ${platform} ok (${directory})`)
}
