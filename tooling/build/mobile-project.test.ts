import { describe, expect, test } from "bun:test"
import { patchAndroid, patchApple } from "./mobile-project"

const gradle = `android {
    defaultConfig { manifestPlaceholders["usesCleartextTraffic"] = "false" }
    buildTypes {
        getByName("release") {
        }
    }
}
`
const activity = `package dev.michiadas.tend.mobile
import androidx.activity.enableEdgeToEdge
class MainActivity {
    super.onCreate(savedInstanceState)
}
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
  test("Android permits LAN traffic, uses light status icons, and signs local APKs", () => {
    const patched = patchAndroid(gradle, activity)
    expect(patched.gradle).toContain('manifestPlaceholders["usesCleartextTraffic"] = "true"')
    expect(patched.gradle).toContain('signingConfig = signingConfigs.getByName("debug")')
    expect(patched.activity).toContain("import androidx.core.view.WindowCompat\n")
    expect(patched.activity).toContain("isAppearanceLightStatusBars = false")
    expect(patchAndroid(patched.gradle, patched.activity)).toEqual(patched)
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
    expect(() => patchAndroid(gradle, activity.replace("import androidx.activity.enableEdgeToEdge\n", ""))).toThrow("enableEdgeToEdge")
    expect(() => patchAndroid(gradle, activity + "    super.onCreate(savedInstanceState)\n")).toThrow("super.onCreate")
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
