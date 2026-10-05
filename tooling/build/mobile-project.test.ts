import { describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { findAppleMain, patchAndroid, patchAndroidManifest, patchApple, patchAppleMain, patchAppleMainMm } from "./mobile-project"

const gradle = `android {
    defaultConfig { manifestPlaceholders["usesCleartextTraffic"] = "false" }
    buildTypes {
        getByName("release") {
        }
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
}
`
const activity = `package dev.michiadas.tend.mobile
import androidx.activity.enableEdgeToEdge
class MainActivity : TauriActivity() {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
}
`
const configChanges = "orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
const manifest = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.CAMERA" />
  <application>
    <activity android:configChanges="${configChanges}" android:name=".MainActivity" android:exported="true">
      <intent-filter><action android:name="android.intent.action.MAIN" /></intent-filter>
    </activity>
    <activity android:name=".OtherActivity" android:configChanges="locale" />
  </application>
</manifest>
`
const project = `name: tend-native
options:
  bundleIdPrefix: dev.michiadas
targets:
  tend-native_iOS:
    sources:
      - path: Externals
    info:
      properties:
        CFBundleVersion: 1
`

describe("mobile project patches", () => {
  test("an Android resource overlay retains the main activity's permission registry and plugin owners", () => {
    const patched = patchAndroidManifest(manifest)
    expect(patched).toBe(manifest.replace(`configChanges="${configChanges}"`, `configChanges="${configChanges}|assetsPaths"`))
    expect(patchAndroidManifest(patched)).toBe(patched)
    expect(patched).toContain('<uses-permission android:name="android.permission.CAMERA" />')
    expect(patched).toContain('<activity android:name=".OtherActivity" android:configChanges="locale" />')
    expect(patched).not.toContain("allKnown")
    expect(patched).not.toContain("resourcesUnused")
    const otherHandlesAssets = manifest.replace('android:configChanges="locale"', 'android:configChanges="locale|assetsPaths"')
    expect(patchAndroidManifest(otherHandlesAssets)).toContain(`configChanges="${configChanges}|assetsPaths"`)
  })

  test("only the exact generated main activity receives the resource update policy", () => {
    const singleQuotes = manifest.replaceAll('"', "'")
    expect(patchAndroidManifest(singleQuotes)).toBe(singleQuotes.replace(`configChanges='${configChanges}'`, `configChanges='${configChanges}|assetsPaths'`))
    const fullyQualified = manifest.replace('android:name=".MainActivity"', 'android:name="dev.michiadas.tend.mobile.MainActivity"')
    expect(patchAndroidManifest(fullyQualified)).toContain(`configChanges="${configChanges}|assetsPaths"`)
    expect(() => patchAndroidManifest(manifest.replace('android:name=".MainActivity"', 'android:name=".OtherMainActivity"'))).toThrow("MainActivity")
    expect(() => patchAndroidManifest(manifest.replace('android:name=".OtherActivity"', 'android:name=".MainActivity"'))).toThrow("MainActivity")
    expect(() => patchAndroidManifest(manifest.replace(`android:configChanges="${configChanges}"`, ""))).toThrow("configChanges")
    expect(() => patchAndroidManifest(manifest.replace(`android:configChanges="${configChanges}"`, `android:configChanges="${configChanges}" android:configChanges="locale"`))).toThrow("configChanges")
    expect(() => patchAndroidManifest(manifest.replace(configChanges, ""))).toThrow("configChanges")
  })

  test("commented activity examples never supply or move the live main activity's flags", () => {
    const comment = '<!-- 🧭 <activity android:name=".MainActivity" android:configChanges="locale" /> -->\n'
    const commented = comment + manifest
    expect(patchAndroidManifest(commented)).toBe(comment + patchAndroidManifest(manifest))
    expect(() => patchAndroidManifest(comment + manifest.replace('android:name=".MainActivity"', 'android:name=".ChangedActivity"'))).toThrow("MainActivity")
    for (const invalid of ["<!-- unclosed", "<!-- nested <!-- invalid --> -->", "<!-- invalid -- interior -->", "<!-- invalid--->"]) {
      expect(() => patchAndroidManifest(invalid + manifest)).toThrow("comment")
    }
  })

  test("the entire active activity tag must have separated, quoted, distinct attributes", () => {
    for (const tag of [
      '<activity android:name=".MainActivity" android:configChanges="locale" android:configChanges=bad />',
      '<activity android:name=".MainActivity" android:name=bad android:configChanges="locale" />',
      '<activity android:name=".MainActivity" android:configChanges="locale"android:configChanges="fontScale" />',
    ]) {
      const source = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application>${tag}</application></manifest>`
      expect(() => patchAndroidManifest(source)).toThrow()
    }
    const malformedDuplicate = '<activity android:name=".MainActivity" android:configChanges="locale\' />'
    expect(() => patchAndroidManifest(manifest.replace("</application>", `${malformedDuplicate}</application>`))).toThrow()
    expect(() => patchAndroidManifest(manifest + "<activity")).toThrow()
  })

  test("Android manifest drift refuses the CLI patch before any generated files change", () => {
    const root = mkdtempSync(join(tmpdir(), "tend-android-manifest-"))
    try {
      const main = join(root, "app", "src", "main")
      const java = join(main, "java", "dev", "michiadas", "tend", "mobile")
      mkdirSync(java, { recursive: true })
      const files = [[join(root, "app", "build.gradle.kts"), gradle], [join(java, "MainActivity.kt"), activity],
        [join(main, "AndroidManifest.xml"), manifest.replace('android:name=".MainActivity"', 'android:name=".ChangedActivity"')]] as const
      for (const [path, value] of files) writeFileSync(path, value)
      const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "mobile-project.ts"), "android", root], { stdout: "pipe", stderr: "pipe" })
      expect(child.exitCode).not.toBe(0)
      expect(child.stderr.toString()).toContain("MainActivity")
      for (const [path, value] of files) expect(readFileSync(path, "utf8")).toBe(value)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  test("Android QR decoding ships the local model with its required public API", () => {
    const patched = patchAndroid(gradle, activity)
    expect(patched.gradle).toContain('implementation("com.google.mlkit:barcode-scanning:17.3.0")')
    expect(patched.gradle).not.toContain("exclude(")
    expect(patched.gradle).toContain('implementation("androidx.webkit:webkit:1.14.0")')
    expect(patchAndroid(patched.gradle, patched.activity)).toEqual(patched)
    const minimal = gradle.slice(0, gradle.indexOf("\ndependencies {"))
    const added = patchAndroid(minimal, activity)
    expect(added.gradle).toContain('dependencies {\n    implementation("com.google.mlkit:barcode-scanning:17.3.0")\n}')
    expect(patchAndroid(added.gradle, added.activity)).toEqual(added)
    expect(() => patchAndroid(gradle + "dependencies {\n}\n", activity)).toThrow("dependencies")
  })

  test("Android permits LAN traffic, lets status icons follow the system, and signs local APKs", () => {
    const patched = patchAndroid(gradle, activity)
    expect(patched.gradle).toContain('manifestPlaceholders["usesCleartextTraffic"] = "true"')
    expect(patched.gradle).toContain('signingConfig = signingConfigs.getByName("debug")')
    expect(patched.activity).not.toContain("isAppearanceLightStatusBars")
    const forced = activity.replace("    super.onCreate(savedInstanceState)\n",
      "    super.onCreate(savedInstanceState)\n    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false\n")
    expect(patchAndroid(gradle, forced).activity).toBe(patched.activity)
    expect(patchAndroid(patched.gradle, patched.activity)).toEqual(patched)
  })

  test("Android publishes the system bars and the cutout to the page, because its WebView's safe area names only the cutout", () => {
    const patched = patchAndroid(gradle, activity).activity
    expect(patched).toContain("import android.webkit.JavascriptInterface\n")
    expect(patched).toContain('class MainActivity : TauriActivity() {\n  override fun onWebViewCreate(webView: WebView) {\n    webView.addJavascriptInterface(TendSystemBars(webView), "TendSystemBars")')
    expect(patched).toContain("WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()")
    expect(patched).toContain("val density = view.resources.displayMetrics.density")
    expect(patched.split("class TendSystemBars").length).toBe(2)
  })

  test("release automation can remove only Tend's debug-signing patch", () => {
    const debug = patchAndroid(gradle, activity)
    const unsigned = patchAndroid(debug.gradle, debug.activity, "unsigned")
    expect(unsigned.gradle).not.toContain('signingConfigs.getByName("debug")')
    expect(patchAndroid(unsigned.gradle, unsigned.activity, "unsigned")).toEqual(unsigned)
    expect(patchAndroid(unsigned.gradle, unsigned.activity)).toEqual(debug)
    const custom = gradle.replace('getByName("release") {', 'getByName("release") {\n            signingConfig = signingConfigs.getByName("production")')
    expect(patchAndroid(custom, activity, "unsigned").gradle).toContain('signingConfigs.getByName("production")')
  })

  test("Android template drift fails before producing patches", () => {
    expect(() => patchAndroid("", activity)).toThrow("usesCleartextTraffic")
    expect(() => patchAndroid(gradle.replace('getByName("release")', "release"), activity)).toThrow("release")
    expect(() => patchAndroid(gradle, activity.replace("    enableEdgeToEdge()\n", ""))).toThrow("enableEdgeToEdge")
    expect(() => patchAndroid(gradle, activity.replace("import androidx.activity.enableEdgeToEdge\n", ""))).toThrow("enableEdgeToEdge")
    expect(() => patchAndroid(gradle, activity.replace(" : TauriActivity()", ""))).toThrow("TauriActivity")
  })

  test("Apple patches permissions, incoming URLs, external archives and optional team idempotently", () => {
    const patched = patchApple(project, "TEAM123")
    for (const key of ["NSAllowsArbitraryLoads: true", "NSAllowsLocalNetworking: true", "NSCameraUsageDescription:",
      "NSLocalNetworkUsageDescription:", "CFBundleURLSchemes: [tend]", "buildPhase: none", "DEVELOPMENT_TEAM: TEAM123"]) {
      expect(patched).toContain(key)
    }
    expect(patchApple(patched, "OTHER")).toBe(patched)
    expect(patchApple(project)).not.toContain("DEVELOPMENT_TEAM")
    expect(patchApple(project.replace("options:\n", ""), "TEAM123")).toContain("DEVELOPMENT_TEAM: TEAM123")
  })

  test("Apple preserves unrelated project settings and refuses missing or ambiguous anchors", () => {
    const existing = project + "# existing settings stay here\n"
    expect(patchApple(existing)).toContain("# existing settings stay here\n")
    expect(() => patchApple(project.replace("        CFBundleVersion: 1\n", ""))).toThrow("CFBundleVersion")
    expect(() => patchApple(project + "      - path: Externals\n")).toThrow("Externals")
  })
})

describe("the iPad's edit menu reaches the generated project", () => {
  const main = `// generated by tauri
import UIKit
import Tauri

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(AppDelegate.self))
`
  const mainMm = `#include "bindings/bindings.h"

int main(int argc, char * argv[]) {
	ffi::start_app();
	return 0;
}
`
  const returnMainMm = `#import <UIKit/UIKit.h>

int main(int argc, char * argv[]) {
  return ffi::start_app();
}
`

  test("our Swift joins the app target's sources, once", () => {
    const patched = patchApple(project)
    expect(patched).toContain("      - path: ../../ios\n")
    expect(patched).toContain("      - path: Externals\n        buildPhase: none\n      - path: ../../ios\n")
    expect(patchApple(patched)).toBe(patched)
  })

  test("the entry point starts the observer BEFORE UIApplicationMain, which never returns", () => {
    const patched = patchAppleMain(main)
    const at = patched.indexOf("TendEditMenuBootstrap.start()")
    expect(at).toBeGreaterThan(-1)
    expect(at).toBeLessThan(patched.indexOf("UIApplicationMain"))
    expect(at).toBeGreaterThan(patched.indexOf("import Tauri"))
    expect(patchAppleMain(patched)).toBe(patched)
  })

  test("an entry point with nothing but imports is drift, not a silent no-op", () => {
    expect(() => patchAppleMain("import UIKit\n// nothing else\n")).toThrow("main.swift")
  })

  test("Objective-C++ entry calls the stable Swift shim before Tauri starts", () => {
    const patched = patchAppleMainMm(mainMm)
    expect(patched).toContain('extern "C" void tend_edit_menu_bootstrap_start(void);')
    expect(patched).toContain("\ttend_edit_menu_bootstrap_start();\n\tffi::start_app();\n\treturn 0;")
    expect(patchAppleMainMm(patched)).toBe(patched)
  })

  test("earlier return-style Objective-C++ entry stays supported", () => {
    const patched = patchAppleMainMm(returnMainMm)
    expect(patched).toContain("  tend_edit_menu_bootstrap_start();\n  return ffi::start_app();")
    expect(patchAppleMainMm(patched)).toBe(patched)
  })

  test("Objective-C++ entry refuses changed or ambiguous startup anchors", () => {
    expect(() => patchAppleMainMm("int main() { return other::start_app(); }")).toThrow("main.mm")
    expect(() => patchAppleMainMm(mainMm.replace("\treturn 0;", "\treturn 1;"))).toThrow("main.mm")
    expect(() => patchAppleMainMm(mainMm.replace("\treturn 0;", "\tffi::start_app();\n\treturn 0;"))).toThrow("main.mm")
    expect(() => patchAppleMainMm(mainMm + "\ntend_edit_menu_bootstrap_start();\n")).toThrow("main.mm")
  })

  test("selects exactly one known generated entry point", () => {
    const root = mkdtempSync(join(tmpdir(), "tend-apple-main-"))
    try {
      const source = join(root, "Sources", "tend-native")
      mkdirSync(source, { recursive: true })
      expect(() => findAppleMain(root)).toThrow("main.swift or main.mm")
      const mm = join(source, "main.mm")
      writeFileSync(mm, mainMm)
      expect(findAppleMain(root)).toBe(mm)
      const swift = join(source, "main.swift")
      writeFileSync(swift, main)
      expect(() => findAppleMain(root)).toThrow("exactly one")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
