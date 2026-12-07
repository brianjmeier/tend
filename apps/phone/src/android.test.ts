import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld, type FakeWorld } from "../../../packages/world/src/fake"
import type { Command, Output, Processes } from "../../../packages/world/src/index"
import type { PhoneWorld } from "./build"
import { ANDROID_GENERATED, ANDROID_GRADLE, ANDROID_MANIFEST, androidDeviceOf, apkOf, buildForAndroid, manifestRefusals, openAndroidOn, patchAndroidBuildTask, patchAndroidGradle, patchAndroidMainActivity, patchAndroidManifest, startAndroidOn } from "./android"

const REPO = "/checkout"
const NODE = "/usr/local/bin/node"
const ADB = "/opt/homebrew/bin/adb"
const SHELL = `${REPO}/native/shell`
const CLI = `${REPO}/node_modules/@tauri-apps/cli/tauri.js`
const APK = apkOf(REPO)
const SDK = "/opt/homebrew/share/android-commandlinetools"
const NDK = `${SDK}/ndk/27.2.12479018`
const JAVA = "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
const LINK = "tend://pair?relay=http%3A%2F%2F127.0.0.1%3A8787&route=abc&code=ABCDEFGH&seal=xyz"

const GENERATED_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application android:usesCleartextTraffic="\${usesCleartextTraffic}">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>`

const GENERATED_GRADLE = `android {
    compileSdk = 37
    defaultConfig {
        targetSdk = 37
    }
}`

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)
const said = (stdout: string, code: number, stderr: string): Output => ({ exit: { kind: "code", code }, stdout: encoded(stdout), stderr: encoded(stderr) })

const benched = async (options?: { readonly failInit?: boolean; readonly failBuild?: boolean; readonly manifest?: string; readonly writeApk?: boolean }) => {
  const bench = fakeWorld(FAKE_START)
  bench.env.set("PATH", "/usr/bin:/bin")
  bench.env.set("HOME", "/Users/someone")
  const write = (path: string, text: string) => bench.files.writeAtomic(path, encoded(text))
  await write(`${SHELL}/tauri.conf.json`, JSON.stringify({ productName: "Tend", identifier: "dev.tend.window" }))
  await write(`${REPO}/.cache/tend/page/index.html`, "<!doctype html>")
  await write(CLI, "tauri cli")
  await write(`${JAVA}/release`, "17")
  await write(`${NDK}/source.properties`, "27")
  await write(`${SDK}/platforms/android-36/android.jar`, "36")
  await write(`${SDK}/platforms/android-35/android.jar`, "35")
  const ran: Command[] = []
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd) => {
      ran.push(cmd)
      if (cmd.program === ADB) {
        if (cmd.args[0] === "devices") return said("List of devices attached\nemulator-5554\tdevice\n", 0, "")
        if (cmd.args[2] === "emu") return said("tend-phone\nOK\n", 0, "")
        return said("Success\n", 0, "")
      }
      if (cmd.args[2] === "init") {
        if (options?.failInit) return said("", 1, "ndk missing")
        await write(`${REPO}/${ANDROID_MANIFEST}`, options?.manifest ?? GENERATED_MANIFEST)
        await write(`${REPO}/${ANDROID_GRADLE}`, GENERATED_GRADLE)
        await write(`${REPO}/${ANDROID_GENERATED}/buildSrc/src/main/java/dev/tend/window/kotlin/BuildTask.kt`, 'val args = listOf("tauri", "android", "android-studio-script");')
        await write(
          `${REPO}/${ANDROID_GENERATED}/app/src/main/java/dev/tend/window/MainActivity.kt`,
          `package dev.tend.window\n\nimport android.os.Bundle\nimport androidx.activity.enableEdgeToEdge\n\nclass MainActivity : TauriActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    enableEdgeToEdge()\n    super.onCreate(savedInstanceState)\n  }\n}\n`,
        )
        return said("Project generated successfully!", 0, "")
      }
      if (options?.failBuild) return said("", 1, "gradle failed")
      if (options?.writeApk ?? true) await write(APK, "apk-bytes")
      return said("Built APK", 0, "")
    },
  }
  const world: PhoneWorld = { files: bench.files, processes, env: bench.env }
  return { bench, world, ran }
}

const read = async (bench: FakeWorld, path: string): Promise<string> => decoded(await bench.files.read(path))

describe("building the Android phone app", () => {
  test("initializes the Android project, patches manifest and gradle to the installed SDK, builds the arm64 debug APK, and returns its path", async () => {
    const { bench, world, ran } = await benched()
    const built = await buildForAndroid(world, { repo: REPO, node: NODE })
    expect(built).toEqual({ kind: "built", apk: APK })
    expect(ran.map((cmd) => [cmd.program, ...cmd.args])).toEqual([
      [NODE, CLI, "android", "init", "--ci"],
      [NODE, CLI, "android", "build", "--debug", "--apk", "--target", "aarch64", "--ci"],
    ])
    const manifest = await read(bench, `${REPO}/${ANDROID_MANIFEST}`)
    const gradle = await read(bench, `${REPO}/${ANDROID_GRADLE}`)
    const task = await read(bench, `${REPO}/${ANDROID_GENERATED}/buildSrc/src/main/java/dev/tend/window/kotlin/BuildTask.kt`)
    const activity = await read(bench, `${REPO}/${ANDROID_GENERATED}/app/src/main/java/dev/tend/window/MainActivity.kt`)
    expect([
      manifestRefusals(manifest),
      gradle.includes("compileSdk = 36"),
      gradle.includes("targetSdk = 36"),
      task.includes(JSON.stringify(CLI)),
      activity.includes("WindowInsetsCompat.Type.ime()"),
      patchAndroidMainActivity(activity) === activity,
    ]).toEqual([[], true, true, true, true, true])
    expect(patchAndroidBuildTask('listOf("tauri", "android", "android-studio-script")', CLI)).toBe(`listOf(${JSON.stringify(CLI)}, "android", "android-studio-script")`)
    expect(ran[0]!.env).toContainEqual(["ANDROID_HOME", SDK])
    expect(ran[0]!.env).toContainEqual(["NDK_HOME", NDK])
    expect(ran[0]!.env).toContainEqual(["JAVA_HOME", JAVA])
    expect(ANDROID_GENERATED).toBe("native/shell/gen/android")
  })

  test("patching manifest and gradle is idempotent and refuses extra permissions or missing intent filter", () => {
    const once = patchAndroidManifest(GENERATED_MANIFEST)
    expect(patchAndroidManifest(once)).toBe(once)
    expect(manifestRefusals(once)).toEqual([])
    expect(manifestRefusals(GENERATED_MANIFEST)).toEqual([
      "it does not register the tend link, so a pairing link would not open it",
      'it does not set android:windowSoftInputMode="adjustResize", so the keyboard could bury the composer',
    ])
    const withCamera = once.replace("INTERNET\" />", 'INTERNET" /><uses-permission android:name="android.permission.CAMERA" />')
    expect(manifestRefusals(withCamera)).toEqual([
      "it asks for a permission with android.permission.CAMERA, and the phone app asks for none besides android.permission.INTERNET: remove it",
    ])
    expect(patchAndroidGradle(GENERATED_GRADLE, 35)).toContain("compileSdk = 35")
    expect(patchAndroidGradle(GENERATED_GRADLE, 37)).toBe(GENERATED_GRADLE)
  })
})

describe("starting and opening links on an Android emulator", () => {
  const PHONE = androidDeviceOf("phone")!

  test("installs the built APK and launches MainActivity on the matching running emulator", async () => {
    const { bench, world, ran } = await benched()
    await bench.files.writeAtomic(APK, encoded("apk"))
    const started = await startAndroidOn(world, { repo: REPO, adb: ADB, device: PHONE })
    expect(started).toEqual({ kind: "started", name: "Tend Android Phone", serial: "emulator-5554" })
    expect(ran.map((cmd) => cmd.args)).toEqual([
      ["devices"],
      ["-s", "emulator-5554", "emu", "avd", "name"],
      ["-s", "emulator-5554", "install", "-r", APK],
      ["-s", "emulator-5554", "shell", "am", "start", "-n", "dev.tend.window/.MainActivity"],
    ])
  })

  test("opens a tend:// link safely quoted through adb shell so query ampersands are preserved", async () => {
    const { world, ran } = await benched()
    const opened = await openAndroidOn(world, { adb: ADB, device: PHONE, link: LINK })
    expect(opened).toEqual({ kind: "opened", name: "Tend Android Phone", serial: "emulator-5554" })
    expect(ran.at(-1)?.args).toEqual(["-s", "emulator-5554", "shell", `am start -a android.intent.action.VIEW -d '${LINK}' dev.tend.window`])
  })

  test("refuses a non-tend link before touching adb", async () => {
    const { world, ran } = await benched()
    const opened = await openAndroidOn(world, { adb: ADB, device: PHONE, link: "https://example.com" })
    expect(opened.kind).toBe("refused")
    expect(ran).toEqual([])
  })
})
