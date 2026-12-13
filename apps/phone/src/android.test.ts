import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld, type FakeWorld } from "../../../packages/world/src/fake"
import type { Command, Output, Processes } from "../../../packages/world/src/index"
import { VERSION_PIN } from "../../../packages/world/src/install"
import type { PhoneWorld } from "./build"
import { ANDROID_GENERATED, ANDROID_GRADLE, ANDROID_MANIFEST, androidDeviceOf, apkOf, buildAndroidRelease, buildForAndroid, manifestRefusals, openAndroidOn, patchAndroidBuildTask, patchAndroidGradle, patchAndroidMainActivity, patchAndroidManifest, startAndroidOn } from "./android"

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

const RELEASE_OUTPUTS = `${REPO}/${ANDROID_GENERATED}/app/build/outputs/apk/universal/release`
const RELEASE_APK = `${RELEASE_OUTPUTS}/app-universal-release-unsigned.apk`
const RELEASE_METADATA = `${RELEASE_OUTPUTS}/output-metadata.json`
const UNSIGNED = `${REPO}/.cache/tend/phone/android/unsigned.apk`
const ICONS = `${REPO}/.cache/phone/android-icons`
const RES = `${REPO}/${ANDROID_GENERATED}/app/src/main/res`

const metadataOf = (element: Record<string, unknown>, top?: Record<string, unknown>): string =>
  JSON.stringify({
    version: 3,
    artifactType: { type: "APK", kind: "Directory" },
    applicationId: "dev.tend.window",
    variantName: "universalRelease",
    elements: [{ type: "SINGLE", filters: [], attributes: [], versionCode: 42, versionName: VERSION_PIN, outputFile: "app-universal-release-unsigned.apk", ...element }],
    elementType: "File",
    ...top,
  })

type Bench = {
  readonly failInit?: boolean
  readonly failBuild?: boolean
  readonly manifest?: string
  readonly gradle?: string
  readonly writeApk?: boolean
  readonly metadata?: string
}

const benched = async (options?: Bench) => {
  const bench = fakeWorld(FAKE_START)
  bench.env.set("PATH", "/usr/bin:/bin")
  bench.env.set("HOME", "/Users/someone")
  bench.env.set("ANDROID_KEYSTORE", "/secrets/release.keystore")
  bench.env.set("ANDROID_KEYSTORE_PASSWORD", "hunter2")
  bench.env.set("ANDROID_KEY_PASSWORD", "hunter3")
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
        await write(`${REPO}/${ANDROID_GRADLE}`, options?.gradle ?? GENERATED_GRADLE)
        await write(`${REPO}/${ANDROID_GENERATED}/buildSrc/src/main/java/dev/tend/window/kotlin/BuildTask.kt`, 'val args = listOf("tauri", "android", "android-studio-script");')
        await write(
          `${REPO}/${ANDROID_GENERATED}/app/src/main/java/dev/tend/window/MainActivity.kt`,
          `package dev.tend.window\n\nimport android.os.Bundle\nimport androidx.activity.enableEdgeToEdge\n\nclass MainActivity : TauriActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    enableEdgeToEdge()\n    super.onCreate(savedInstanceState)\n  }\n}\n`,
        )
        return said("Project generated successfully!", 0, "")
      }
      if (cmd.args[1] === "icon") {
        const output = cmd.args[cmd.args.indexOf("--output") + 1]!
        await write(`${output}/android/mipmap-hdpi/ic_launcher.png`, "tend-leaf")
        await write(`${output}/android/values/ic_launcher_background.xml`, "<resources />")
        await write(`${output}/ios/AppIcon-512@2x.png`, "ios-leaf")
        return said("", 0, "")
      }
      if (options?.failBuild) return said("", 1, "gradle failed")
      const release = !cmd.args.includes("--debug")
      if (options?.writeApk ?? true) await write(release ? RELEASE_APK : APK, release ? "release-apk-bytes" : "apk-bytes")
      const asked = release ? (JSON.parse(cmd.args[cmd.args.indexOf("--config") + 1]!) as { readonly bundle: { readonly android: { readonly versionCode: number } } }) : null
      if (asked !== null) await write(RELEASE_METADATA, options?.metadata ?? metadataOf({ versionCode: asked.bundle.android.versionCode }))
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
    expect(secretsHandedOn(ran)).toEqual([])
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

const secretsHandedOn = (ran: readonly Command[]): readonly string[] => ran.flatMap((cmd) => cmd.env.map(([name]) => name).filter((name) => name.includes("KEY")))

describe("building the unsigned Android release APK for a beta", () => {
  const CONFIG = JSON.stringify({ version: VERSION_PIN, bundle: { android: { versionCode: 42 } } })

  test("builds every Android target in release with the caller's version code and the pinned version name, and leaves one unsigned universal APK under .cache", async () => {
    const { bench, world, ran } = await benched()
    const built = await buildAndroidRelease(world, { repo: REPO, node: NODE, versionCode: "42" })
    expect(built).toEqual({ kind: "built", apk: UNSIGNED, versionCode: 42, versionName: VERSION_PIN })
    expect(ran.map((cmd) => [cmd.program, ...cmd.args])).toEqual([
      [NODE, CLI, "android", "init", "--ci"],
      [NODE, CLI, "icon", `${SHELL}/icons/icon.png`, "--output", ICONS],
      [NODE, CLI, "android", "build", "--apk", "--ci", "--config", CONFIG],
    ])
    expect([
      await read(bench, UNSIGNED),
      await read(bench, `${RES}/mipmap-hdpi/ic_launcher.png`),
      await read(bench, `${RES}/values/ic_launcher_background.xml`),
      (await bench.files.kind(`${RES}/AppIcon-512@2x.png`)).kind,
      manifestRefusals(await read(bench, `${REPO}/${ANDROID_MANIFEST}`)),
      secretsHandedOn(ran),
    ]).toEqual(["release-apk-bytes", "tend-leaf", "<resources />", "missing", [], []])
  })

  test("refuses a version code that is not a whole number from 1 to 2100000000 before running anything, and removes an earlier unsigned APK", async () => {
    for (const versionCode of ["", "0", "-1", "01", "1.5", "1e3", " 7", "abc", "2100000001", "99999999999"]) {
      const { bench, world, ran } = await benched()
      await bench.files.writeAtomic(UNSIGNED, encoded("old"))
      const built = await buildAndroidRelease(world, { repo: REPO, node: NODE, versionCode })
      expect([versionCode, built.kind, ran.length, (await bench.files.kind(UNSIGNED)).kind]).toEqual([versionCode, "refused", 0, "missing"])
    }
    const { world } = await benched()
    expect((await buildAndroidRelease(world, { repo: REPO, node: NODE, versionCode: "2100000000" })).kind).toBe("built")
  })

  test("an APK left by an earlier build is never handed on when this build fails or writes none", async () => {
    for (const options of [{ failBuild: true }, { writeApk: false }] as const) {
      const { bench, world } = await benched(options)
      await bench.files.writeAtomic(UNSIGNED, encoded("old"))
      await bench.files.writeAtomic(RELEASE_APK, encoded("old"))
      await bench.files.writeAtomic(RELEASE_METADATA, encoded(metadataOf({})))
      const built = await buildAndroidRelease(world, { repo: REPO, node: NODE, versionCode: "42" })
      expect([built.kind, (await bench.files.kind(UNSIGNED)).kind]).toEqual(["refused", "missing"])
    }
  })

  test("refuses a project whose Gradle would sign the release itself, before building", async () => {
    const gradle = GENERATED_GRADLE.replace("defaultConfig {", 'signingConfigs { create("release") { storeFile = file(System.getenv("ANDROID_KEYSTORE")) } }\n    defaultConfig {')
    const { bench, world, ran } = await benched({ gradle })
    const built = await buildAndroidRelease(world, { repo: REPO, node: NODE, versionCode: "42" })
    expect([built.kind, ran.some((cmd) => cmd.args.includes("build")), (await bench.files.kind(UNSIGNED)).kind]).toEqual(["refused", false, "missing"])
  })

  test("refuses an APK whose build record names another app, version, variant or a signed file", async () => {
    const cases: readonly (readonly [string, string])[] = [
      [metadataOf({}, { applicationId: "dev.other.app" }), "its application id is dev.other.app, not dev.tend.window"],
      [metadataOf({}, { variantName: "universalDebug" }), "it is the universalDebug build, not universalRelease"],
      [metadataOf({ versionCode: 7 }), "its version code is 7, not 42"],
      [metadataOf({ versionName: "9.9.9" }), `its version name is 9.9.9, not ${VERSION_PIN}`],
      [metadataOf({ outputFile: "app-universal-release.apk" }), "its APK is app-universal-release.apk, not the unsigned app-universal-release-unsigned.apk"],
      [metadataOf({}, { elements: [] }), "it lists 0 APKs, not one universal APK"],
      ["not json", "it is not JSON"],
    ]
    for (const [metadata, why] of cases) {
      const { bench, world } = await benched({ metadata })
      const built = await buildAndroidRelease(world, { repo: REPO, node: NODE, versionCode: "42" })
      expect([built.kind === "refused" && built.why.includes(`- ${why}`), (await bench.files.kind(UNSIGNED)).kind]).toEqual([true, "missing"])
    }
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
