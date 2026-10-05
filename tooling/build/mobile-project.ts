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

export function patchAndroidManifest(text: string) {
  const masked = text.replace(/<!--[\s\S]*?-->/g, comment => {
    const body = comment.slice(4, -3)
    if (body.includes("--") || body.endsWith("-")) drift("valid non-nested XML comments")
    return comment.replace(/[^\r\n]/g, " ")
  })
  if (masked.includes("<!--")) drift("terminated XML comments")
  const attributes = (tag: string) => {
    const held: { name: string; value: string; at: number }[] = []
    let at = "<activity".length
    while (at < tag.length) {
      const space = /^\s+/.exec(tag.slice(at))
      if (space) at += space[0].length
      if (/^\/?>$/.test(tag.slice(at))) return held
      if (!space) drift("whitespace between activity attributes")
      const header = /^([A-Za-z_][\w:.-]*)\s*=\s*(["'])/.exec(tag.slice(at))
      if (!header) return drift("quoted activity attribute values")
      const valueAt = at + header[0].length
      const end = tag.indexOf(header[2]!, valueAt)
      if (end < 0 || tag.slice(valueAt, end).includes("<")) drift("valid quoted activity attribute values")
      const name = header[1]!
      if (held.some(attribute => attribute.name === name)) drift(`distinct activity ${name} attributes`)
      held.push({ name, value: tag.slice(valueAt, end), at: valueAt })
      at = end + 1
    }
    return drift("closed activity opening tag")
  }
  const starts = [...masked.matchAll(/<activity(?=\s|\/?>|$)/g)]
  const openings = [...masked.matchAll(/<activity(?=\s|\/?>)(?:[^"'<>]|"[^"]*"|'[^']*')*>/g)]
  if (starts.length !== openings.length || starts.some((start, index) => start.index !== openings[index]!.index)) {
    drift("complete activity opening tags")
  }
  const activities = openings
    .map(opening => ({ opening, attributes: attributes(opening[0]) }))
  const main = activities.filter(activity => activity.attributes.some(attribute =>
    attribute.name === "android:name" && [".MainActivity", "dev.michiadas.tend.mobile.MainActivity"].includes(attribute.value),
  ))
  if (main.length !== 1) drift("exactly one generated MainActivity")
  const { opening, attributes: held } = main[0]!
  const configured = held.filter(attribute => attribute.name === "android:configChanges")
  if (configured.length !== 1) drift("one MainActivity android:configChanges")
  const attribute = configured[0]!
  const value = attribute.value
  const flags = value.split("|")
  if (flags.some(flag => !/^[A-Za-z][A-Za-z0-9]*$/.test(flag)) || new Set(flags).size !== flags.length) {
    drift("nonempty distinct MainActivity configChanges flags")
  }
  if (flags.includes("assetsPaths")) return text
  // Runtime overlays replace Android's asset paths. Retain the existing
  // activity so its stock permission registry and plugin lifecycle owners
  // remain live. Tauri forwards configuration updates to AppCompat and plugins.
  const at = opening.index! + attribute.at
  return text.slice(0, at) + value + "|assetsPaths" + text.slice(at + value.length)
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
  if (!activity.includes("enableEdgeToEdge()")) drift("enableEdgeToEdge()")
  activity = activity.replace("    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false\n", "")
  if (!activity.includes(SYSTEM_BARS_BRIDGE)) {
    const edgeToEdge = "import androidx.activity.enableEdgeToEdge\n"
    activity = insertOnce(activity, edgeToEdge, SYSTEM_BARS_IMPORTS + edgeToEdge)
    const opening = "class MainActivity : TauriActivity() {\n"
    activity = insertOnce(activity, opening, opening + SYSTEM_BARS_HOOK)
    activity = `${activity.trimEnd()}\n\n${SYSTEM_BARS_BRIDGE}`
  }
  const barcode = '    implementation("com.google.mlkit:barcode-scanning:17.3.0")\n'
  if (!gradle.includes(barcode)) {
    const dependencies = "\ndependencies {\n"
    gradle = gradle.includes(dependencies)
      ? insertOnce(gradle, dependencies, dependencies + barcode)
      : `${gradle.trimEnd()}\n\ndependencies {\n${barcode}}\n`
  } else if (gradle.split(barcode).length !== 2) {
    drift("one bundled barcode decoder")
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
  const ours = "      - path: ../../ios\n"
  if (!text.includes(ours)) text = insertOnce(text, patched, patched + ours)
  if (team && !text.includes("DEVELOPMENT_TEAM")) {
    const settings = `settings:\n  base:\n    DEVELOPMENT_TEAM: ${team}\n`
    text = text.includes("options:") ? text.replace("options:", () => settings + "options:") : text + "\n" + settings
  }
  return text
}

export function patchAppleMain(text: string) {
  const call = "TendEditMenuBootstrap.start()\n"
  if (text.includes(call)) return text
  const lines = text.split("\n")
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

export function patchAppleMainMm(text: string) {
  const startup = "ffi::start_app();"
  const declaration = 'extern "C" void tend_edit_menu_bootstrap_start(void);\n'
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
    const manifest = join(directory, "app/src/main/AndroidManifest.xml")
    if (signingMode !== "debug" && signingMode !== "unsigned") throw new Error("gen-patch: Android signing mode must be debug or unsigned")
    const patchedManifest = patchAndroidManifest(readFileSync(manifest, "utf8"))
    const patched = patchAndroid(readFileSync(gradle, "utf8"), readFileSync(activity, "utf8"), signingMode)
    writeFileSync(gradle, patched.gradle)
    writeFileSync(activity, patched.activity)
    writeFileSync(manifest, patchedManifest)
  } else if (platform === "apple") {
    const project = join(directory, "project.yml")
    const patched = patchApple(readFileSync(project, "utf8"), process.env.APPLE_DEVELOPMENT_TEAM)
    const entry = findAppleMain(directory)
    const original = readFileSync(entry, "utf8")
    const patchedMain = entry.endsWith(".mm") ? patchAppleMainMm(original) : patchAppleMain(original)
    writeFileSync(project, patched)
    // Delegate to the same preparation shim used by desktop and Android builds.
    writeFileSync(join(directory, "tauri"), '#!/usr/bin/env node\nimport "../../tauri"\n', { mode: 0o755 })
    writeFileSync(entry, patchedMain)
  } else throw new Error("Expected android or apple")
  console.log(`gen-patch: ${platform} ok (${directory})`)
}
