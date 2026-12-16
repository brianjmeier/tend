import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld, type FakeWorld } from "../../../packages/world/src/fake"
import type { Command, Output, Processes } from "../../../packages/world/src/index"
import { VERSION_PIN } from "../../../packages/world/src/install"
import { buildForTestFlight, profileRefusals, type BetaAsked, type BetaWorld, type Profile } from "./ios-beta-build"

const REPO = "/checkout"
const NODE = "/usr/local/bin/node"
const XCODEGEN = "/opt/homebrew/bin/xcodegen"
const XCODEBUILD = "/usr/bin/xcodebuild"
const PLUTIL = "/usr/bin/plutil"
const CODESIGN = "/usr/bin/codesign"
const UNZIP = "/usr/bin/unzip"
const SECURITY = "/usr/bin/security"
const SHELL = `${REPO}/native/shell`
const CLI = `${REPO}/node_modules/@tauri-apps/cli/tauri.js`
const GENERATED = `${SHELL}/gen/apple`
const EXPORT_DIR = `${GENERATED}/build/testflight`
const EXPORTED = `${EXPORT_DIR}/Tend.ipa`
const OPTIONS = `${GENERATED}/build/ExportOptions.plist`
const ARCHIVE = `${GENERATED}/build/tend-window_iOS.xcarchive`
const IPA = `${REPO}/.cache/tend/phone/ios/Tend.ipa`
const UNPACKED = `${REPO}/.cache/phone/ipa`
const APP = `${UNPACKED}/Payload/Tend.app`
const APP_PRIVACY = `${APP}/PrivacyInfo.xcprivacy`
const SHARE_PRIVACY = `${APP}/PlugIns/TendShare.appex/PrivacyInfo.xcprivacy`
const PRIVACY = JSON.stringify({ NSPrivacyAccessedAPITypes: [{ NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp", NSPrivacyAccessedAPITypeReasons: ["C617.1"] }] })
const TEAM = "ABCDE12345"
const PROFILE = "Tend App Store"
const ASKED: BetaAsked = { repo: REPO, build: "42", node: NODE, xcodegen: XCODEGEN, xcodebuild: XCODEBUILD, plutil: PLUTIL, codesign: CODESIGN, unzip: UNZIP, security: SECURITY }
const ENV = [["PATH", "/usr/bin:/bin"], ["HOME", "/Users/runner"], ["USER", "runner"], ["APPLE_DEVELOPMENT_TEAM", TEAM], ["APPLE_PROVISIONING_PROFILE", PROFILE], ["IOS_CERTIFICATE_PASSWORD", "never handed on"]] as const
const CONF = { name: "Tend", identifier: "dev.tend.window" }

const projectFor = (team: string): string => `name: tend
settings:
  base:
    PRODUCT_NAME: Tend
    DEVELOPMENT_TEAM: ${team}
targets:
  tend_iOS:
    preBuildScripts:
      - script: node tauri ios xcode-script -v --platform \${PLATFORM_DISPLAY_NAME:?}
`

const SIGNED_PROJECT = `name: tend
settings:
  base:
    PRODUCT_NAME: Tend
    DEVELOPMENT_TEAM: ${TEAM}
    CODE_SIGN_STYLE: Manual
    "CODE_SIGN_IDENTITY[sdk=iphoneos*]": "Apple Distribution"
    "PROVISIONING_PROFILE_SPECIFIER[sdk=iphoneos*]": "${PROFILE}"
targets:
  tend_iOS:
    preBuildScripts:
      - script: node tauri ios xcode-script -v --platform \${PLATFORM_DISPLAY_NAME:?}
`

const GOOD_INFO = {
  CFBundleIdentifier: "dev.tend.window",
  CFBundleName: "Tend",
  CFBundleShortVersionString: VERSION_PIN,
  CFBundleVersion: "42",
  CFBundleSupportedPlatforms: ["iPhoneOS"],
  CFBundleURLTypes: [{ CFBundleURLName: "dev.tend.window", CFBundleURLSchemes: ["tend"] }],
  NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
  UIDeviceFamily: [1, 2],
  "UISupportedInterfaceOrientations~ipad": ["UIInterfaceOrientationPortrait", "UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"],
}

const NOW = FAKE_START

const STORED_PROFILE: Readonly<Record<string, string>> = {
  ExpirationDate: "2027-01-02T03:04:05Z",
  TeamIdentifier: `[\n  "${TEAM}"\n]`,
  "Entitlements.application-identifier": `${TEAM}.dev.tend.window`,
  "Entitlements.get-task-allow": "false",
  "Entitlements.beta-reports-active": "true",
  ProvisionsAllDevices: "false",
}

const GOOD_PROFILE: Profile = { expires: "2027-01-02T03:04:05Z", teams: `["${TEAM}"]`, app: `${TEAM}.dev.tend.window`, debuggable: "false", testFlight: "true", devices: null, allDevices: null }

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const said = (stdout: string, code: number, stderr: string): Output => ({ exit: { kind: "code", code }, stdout: encoded(stdout), stderr: encoded(stderr) })

type Setup = {
  readonly missingManifest?: string
  readonly initTeam: string | null
  readonly exports: boolean
  readonly info: object
  readonly profile: Readonly<Record<string, string>>
  readonly unreadable: string | null
  readonly verifies: boolean
  readonly signedFor: string
  readonly plugIns: readonly string[]
  readonly extensionProfiles: Readonly<Record<string, Readonly<Record<string, string>>>>
}

const SETUP: Setup = { initTeam: null, exports: true, info: GOOD_INFO, profile: STORED_PROFILE, unreadable: null, verifies: true, signedFor: TEAM, plugIns: [], extensionProfiles: {} }

const ENTITLEMENTS = JSON.stringify({ "com.apple.security.application-groups": ["group.dev.tend.window"] })

const SURFACE_PROFILE: Readonly<Record<string, string>> = { ...STORED_PROFILE, "Entitlements.aps-environment": "production", Entitlements: ENTITLEMENTS }

const extensionProfile = (id: string): Readonly<Record<string, string>> => ({ ...STORED_PROFILE, "Entitlements.application-identifier": `${TEAM}.${id}`, Entitlements: ENTITLEMENTS })

const WIDGET_PROFILE = "Tend Widget Store"
const SHARE_PROFILE = "Tend Share Store"

const SURFACES: Setup = {
  ...SETUP,
  profile: SURFACE_PROFILE,
  plugIns: ["TendWidget", "TendShare"],
  extensionProfiles: { TendWidget: extensionProfile("dev.tend.window.widget"), TendShare: extensionProfile("dev.tend.window.share") },
}

const PLUGGED = /\/PlugIns\/([^/]+)\.appex\//

const profileText = (embedded: string): string => {
  const plugIn = PLUGGED.exec(embedded)?.[1] ?? null
  return plugIn === null ? "<plist>the profile</plist>" : `<plist>the ${plugIn} profile</plist>`
}

const profileFor = (setup: Setup, stdin: Uint8Array): Readonly<Record<string, string>> => {
  const plugIn = /the (\S+) profile/.exec(new TextDecoder().decode(stdin))?.[1] ?? null
  return plugIn === null ? setup.profile : (setup.extensionProfiles[plugIn] ?? {})
}

const plutilOnProfile = (setup: Setup, args: readonly string[], stdin: Uint8Array): Output => {
  if (args[0] === "-convert") return said("", 1, "<stdin>: Invalid object in plist for JSON format")
  const key = args[1]!
  if (key === setup.unreadable) return said("", 1, "<stdin>: Property List error: Unexpected character b at line 1")
  const value = profileFor(setup, stdin)[key]
  return value === undefined ? said("", 1, `<stdin>: Could not extract value, error: No value at that key path or invalid key path: ${key}`) : said(value, 0, "")
}

type Bench = { readonly bench: FakeWorld; readonly world: BetaWorld; readonly ran: Command[]; readonly generated: string[] }

const benched = async (setup: Setup): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START)
  for (const [name, value] of ENV) bench.env.set(name, value)
  const write = (path: string, text: string) => bench.files.writeAtomic(path, encoded(text))
  const read = async (path: string) => new TextDecoder().decode(await bench.files.read(path))
  await write(`${SHELL}/tauri.conf.json`, JSON.stringify({ productName: "Tend", identifier: "dev.tend.window" }))
  await write(`${REPO}/.cache/tend/page/index.html`, "<!doctype html>")
  await write(`${SHELL}/icons/phone.json`, '{"default":"phone.png","android_fg":"adaptive.png","bg_color":"#104B37"}')
  await write(CLI, "the Tauri CLI")
  const ran: Command[] = []
  const generated: string[] = []
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd) => {
      ran.push(cmd)
      const [first, second, third] = cmd.args
      if (cmd.program === XCODEGEN) {
        generated.push(await read(`${GENERATED}/project.yml`))
        return said("Created project", 0, "")
      }
      if (cmd.program === UNZIP) {
        const into = cmd.args[3]!
        if ((await bench.files.kind(into)).kind !== "missing") return said("", 1, `replace ${into}/Payload/Tend.app/Info.plist? [y]es, [n]o`)
        await write(`${into}/Payload/Tend.app/Info.plist`, "binary plist")
        await write(`${into}/Payload/Tend.app/embedded.mobileprovision`, "signed profile")
        for (const plugIn of setup.plugIns) {
          await write(`${into}/Payload/Tend.app/PlugIns/${plugIn}.appex/Info.plist`, "binary plist")
          await write(`${into}/Payload/Tend.app/PlugIns/${plugIn}.appex/embedded.mobileprovision`, "signed profile")
        }
        return said("", 0, "")
      }
      if (cmd.program === SECURITY) return said(profileText(cmd.args.at(-1)!), 0, "")
      if (cmd.program === PLUTIL && second === "xml1") {
        await write(OPTIONS, new TextDecoder().decode(cmd.stdin))
        return said("", 0, "")
      }
      if (cmd.program === XCODEBUILD) {
        if (setup.exports) await write(EXPORTED, "the new ipa")
        return said("", 0, "")
      }
      if (cmd.program === PLUTIL && cmd.args.at(-1) === "-") return plutilOnProfile(setup, cmd.args, cmd.stdin)
      if (cmd.program === PLUTIL && cmd.args.at(-1)?.endsWith(".xcprivacy")) {
        return cmd.args.at(-1) === setup.missingManifest ? said("", 1, "No such file") : said(PRIVACY, 0, "")
      }
      if (cmd.program === PLUTIL) return said(JSON.stringify(setup.info), 0, "")
      if (cmd.program === CODESIGN && first === "--verify") return setup.verifies ? said("", 0, "") : said("", 1, `${APP}: a sealed resource is missing or invalid`)
      if (cmd.program === CODESIGN) return said("", 0, `Executable=${APP}/Tend\nTeamIdentifier=${setup.signedFor}\n`)
      if (first !== CLI) return said("", 127, `${cmd.program} was not expected`)
      if (second === "ios" && third === "init") {
        const handed = cmd.env.find(([name]) => name === "APPLE_DEVELOPMENT_TEAM")?.[1] ?? ""
        await write(`${GENERATED}/project.yml`, projectFor(setup.initTeam ?? handed))
        return said("Project generated successfully!", 0, "")
      }
      if (second === "icon") {
        await write(`${REPO}/.cache/phone/icons/ios/AppIcon-60x60@3x.png`, "Tendy at 180")
        return said("", 0, "")
      }
      await bench.files.createDirAll(ARCHIVE)
      return said("Finished 1 iOS Bundle", 0, "")
    },
  }
  return { bench, world: { files: bench.files, processes, env: bench.env, clock: bench.clock }, ran, generated }
}

const refusedWith = (answer: Awaited<ReturnType<typeof buildForTestFlight>>): string => {
  if (answer.kind !== "refused") throw new Error(`expected a refusal, and it was ${answer.kind}`)
  return answer.why
}

const textAt = async (bench: FakeWorld, path: string): Promise<string> => new TextDecoder().decode(await bench.files.read(path))

describe("the iPhone and iPad beta build for TestFlight", () => {
  test("archives for an arm64 device, exports for App Store Connect with the pinned version and the asked build number, checks the IPA, and answers where it is", async () => {
    const { bench, ran, world } = await benched(SETUP)
    expect(await buildForTestFlight(world, ASKED)).toEqual({ kind: "built", ipa: IPA })
    const overlay = JSON.stringify({ version: VERSION_PIN, bundle: { iOS: { bundleVersion: "42" } } })
    expect(ran.map((cmd) => [cmd.program, ...cmd.args])).toEqual([
      [NODE, CLI, "ios", "init", "--ci"],
      [NODE, CLI, "icon", `${SHELL}/icons/phone.json`, "--output", `${REPO}/.cache/phone/icons`],
      [XCODEGEN, "generate", "--spec", "project.yml"],
      [NODE, CLI, "ios", "build", "--target", "aarch64", "--archive-only", "--config", overlay, "--ci"],
      [PLUTIL, "-convert", "xml1", "-o", OPTIONS, "-"],
      [XCODEBUILD, "-exportArchive", "-archivePath", ARCHIVE, "-exportOptionsPlist", OPTIONS, "-exportPath", EXPORT_DIR],
      [UNZIP, "-q", EXPORTED, "-d", UNPACKED],
      [CODESIGN, "--verify", "--deep", "--strict", APP],
      [PLUTIL, "-convert", "json", "-o", "-", `${APP}/Info.plist`],
      [CODESIGN, "-dv", APP],
      [PLUTIL, "-convert", "json", "-o", "-", APP_PRIVACY],
      [SECURITY, "cms", "-D", "-i", `${APP}/embedded.mobileprovision`],
      [PLUTIL, "-extract", "ExpirationDate", "raw", "-o", "-", "-"],
      [PLUTIL, "-extract", "TeamIdentifier", "json", "-o", "-", "-"],
      [PLUTIL, "-extract", "Entitlements.application-identifier", "raw", "-o", "-", "-"],
      [PLUTIL, "-extract", "Entitlements.get-task-allow", "raw", "-o", "-", "-"],
      [PLUTIL, "-extract", "Entitlements.beta-reports-active", "raw", "-o", "-", "-"],
      [PLUTIL, "-extract", "ProvisionedDevices", "json", "-o", "-", "-"],
      [PLUTIL, "-extract", "ProvisionsAllDevices", "raw", "-o", "-", "-"],
    ])
    for (const cmd of ran.slice(-7)) expect(new TextDecoder().decode(cmd.stdin)).toBe("<plist>the profile</plist>")
    expect(ran.find((cmd) => cmd.program === XCODEGEN)!.cwd).toBe(GENERATED)
    expect(JSON.parse(await textAt(bench, OPTIONS))).toEqual({
      method: "app-store-connect", destination: "export", teamID: TEAM, signingStyle: "manual",
      signingCertificate: "Apple Distribution", manageAppVersionAndBuildNumber: false,
      provisioningProfiles: { "dev.tend.window": PROFILE },
    })
    expect(await textAt(bench, IPA)).toBe("the new ipa")
    expect(await bench.files.kind(EXPORTED)).toEqual({ kind: "missing" })
  })

  test("hands the Apple team on to Tauri and nothing secret, and never builds for debugging", async () => {
    const { ran, world } = await benched(SETUP)
    await buildForTestFlight(world, ASKED)
    for (const cmd of ran.filter((one) => one.program === NODE)) expect(cmd.env).toEqual([["PATH", "/usr/bin:/bin"], ["HOME", "/Users/runner"], ["USER", "runner"], ["APPLE_DEVELOPMENT_TEAM", TEAM]])
    expect(ran.flatMap((cmd) => cmd.args)).not.toContain("--debug")
  })

  test("signs the generated project by hand for Apple Distribution with the named profile, the same on every build", async () => {
    const { generated, world } = await benched(SETUP)
    await buildForTestFlight(world, ASKED)
    await buildForTestFlight(world, ASKED)
    expect(generated).toEqual([`include:\n  - surfaces.yml\n${SIGNED_PROJECT}`, `include:\n  - surfaces.yml\n${SIGNED_PROJECT}`])
  })

  test("with neither extension profile named, ships the surface code alone: no capability, extension or flag that the app's profile would have to hold", async () => {
    const { bench, world } = await benched(SETUP)
    expect(await buildForTestFlight(world, ASKED)).toEqual({ kind: "built", ipa: IPA })
    const spec = JSON.parse(await textAt(bench, `${GENERATED}/surfaces.yml`))
    expect(Object.keys(spec.targets)).toEqual(["tend_iOS"])
    expect(spec.targets.tend_iOS.entitlements).toBeUndefined()
    expect(spec.targets.tend_iOS.settings.base.SWIFT_ACTIVE_COMPILATION_CONDITIONS).toBeUndefined()
  })

  test("refuses, before anything runs, one extension profile named without the other", async () => {
    for (const [set, unset] of [["APPLE_WIDGET_PROVISIONING_PROFILE", "APPLE_SHARE_PROVISIONING_PROFILE"], ["APPLE_SHARE_PROVISIONING_PROFILE", "APPLE_WIDGET_PROVISIONING_PROFILE"]] as const) {
      const { bench, ran, world } = await benched(SETUP)
      bench.env.set(set, "A profile")
      expect(refusedWith(await buildForTestFlight(world, ASKED))).toBe(`${set} is set and ${unset} is not: name both profiles to ship the widget, share sheet and push, or neither to ship without them.`)
      expect(ran).toEqual([])
    }
  })

  test("with both extension profiles named, signs each extension with its own profile, asks production push, and checks every profile in the IPA", async () => {
    const { bench, ran, world } = await benched(SURFACES)
    bench.env.set("APPLE_WIDGET_PROVISIONING_PROFILE", WIDGET_PROFILE)
    bench.env.set("APPLE_SHARE_PROVISIONING_PROFILE", SHARE_PROFILE)
    expect(await buildForTestFlight(world, ASKED)).toEqual({ kind: "built", ipa: IPA })
    const spec = JSON.parse(await textAt(bench, `${GENERATED}/surfaces.yml`))
    expect(spec.targets.tend_iOS.entitlements.properties["aps-environment"]).toBe("production")
    expect(JSON.parse(await textAt(bench, OPTIONS)).provisioningProfiles).toEqual({
      "dev.tend.window": PROFILE, "dev.tend.window.widget": WIDGET_PROFILE, "dev.tend.window.share": SHARE_PROFILE,
    })
    expect(spec.targets.TendWidget.settings.base["PROVISIONING_PROFILE_SPECIFIER[sdk=iphoneos*]"]).toBe(WIDGET_PROFILE)
    expect(spec.targets.TendShare.settings.base["PROVISIONING_PROFILE_SPECIFIER[sdk=iphoneos*]"]).toBe(SHARE_PROFILE)
    expect(spec.targets.TendWidget.info.properties).toMatchObject({ CFBundleShortVersionString: VERSION_PIN, CFBundleVersion: "42" })
    expect(ran.filter((cmd) => cmd.program === SECURITY).map((cmd) => cmd.args.at(-1))).toEqual([
      `${APP}/embedded.mobileprovision`,
      `${APP}/PlugIns/TendWidget.appex/embedded.mobileprovision`,
      `${APP}/PlugIns/TendShare.appex/embedded.mobileprovision`,
    ])
  })

  test("keeps no IPA missing the main app manifest or the enabled share extension’s own manifest", async () => {
    for (const missingManifest of [APP_PRIVACY, SHARE_PRIVACY]) {
      const withShare = missingManifest === SHARE_PRIVACY
      const { bench, world } = await benched({ ...(withShare ? SURFACES : SETUP), missingManifest })
      if (withShare) {
        bench.env.set("APPLE_WIDGET_PROVISIONING_PROFILE", WIDGET_PROFILE)
        bench.env.set("APPLE_SHARE_PROVISIONING_PROFILE", SHARE_PROFILE)
      }
      expect(refusedWith(await buildForTestFlight(world, ASKED))).toBe(`${missingManifest} could not be read: No such file`)
      expect(await bench.files.kind(IPA)).toEqual({ kind: "missing" })
    }
  })

  test("keeps no IPA whose profiles lack production push or the app group, or whose extension profile is for another app", async () => {
    const refusals = async (setup: Setup) => {
      const { bench, world } = await benched(setup)
      bench.env.set("APPLE_WIDGET_PROVISIONING_PROFILE", WIDGET_PROFILE)
      bench.env.set("APPLE_SHARE_PROVISIONING_PROFILE", SHARE_PROFILE)
      const why = refusedWith(await buildForTestFlight(world, ASKED))
      expect(await bench.files.kind(IPA)).toEqual({ kind: "missing" })
      return why
    }
    expect(await refusals({ ...SURFACES, profile: STORED_PROFILE })).toBe(
      `${APP}/embedded.mobileprovision is not an App Store Connect profile for Tend:\n- it does not allow production push (aps-environment), so APNs would refuse the app's token\n- it does not hold the app group group.dev.tend.window, so the widget and share sheet could not reach the app`,
    )
    expect(await refusals({ ...SURFACES, extensionProfiles: { ...SURFACES.extensionProfiles, TendShare: extensionProfile("dev.tend.window") } })).toBe(
      `${APP}/PlugIns/TendShare.appex/embedded.mobileprovision is not an App Store Connect profile for Tend:\n- it is not for the app ${TEAM}.dev.tend.window.share`,
    )
    expect(await refusals({ ...SURFACES, plugIns: ["TendWidget"] })).toBe(`${APP} is not what Tend needs:\n- ${APP} holds no TendShare.appex, so the share sheet would not appear`)
  })

  test("refuses a build number that is not a positive whole number, before anything runs or is removed", async () => {
    for (const build of ["", "0", "01", "-3", "1.2", "4e2", "seven", " 7"]) {
      const { bench, ran, world } = await benched(SETUP)
      await bench.files.writeAtomic(IPA, encoded("an older ipa"))
      expect(refusedWith(await buildForTestFlight(world, { ...ASKED, build }))).toBe(`${JSON.stringify(build)} is not a build number: give a positive whole number, higher than the last one sent to App Store Connect.`)
      expect(ran).toEqual([])
      expect(await textAt(bench, IPA)).toBe("an older ipa")
    }
  })

  test("refuses, before anything runs, no Apple team, no provisioning profile, or no xcodegen", async () => {
    for (const name of ["APPLE_DEVELOPMENT_TEAM", "APPLE_PROVISIONING_PROFILE"]) {
      const { bench, ran, world } = await benched(SETUP)
      bench.env.set(name, "")
      expect(refusedWith(await buildForTestFlight(world, ASKED))).toBe(`${name} is not set, and a TestFlight build is signed with it.`)
      expect(ran).toEqual([])
    }
    const { ran, world } = await benched(SETUP)
    expect(refusedWith(await buildForTestFlight(world, { ...ASKED, xcodegen: null }))).toBe("The Xcode project is made again by xcodegen, and xcodegen is not on the PATH.")
    expect(ran).toEqual([])
  })

  test("leaves no IPA from an earlier build when this one fails", async () => {
    const { bench, world } = await benched({ ...SETUP, exports: false })
    await bench.files.writeAtomic(IPA, encoded("an older ipa"))
    await bench.files.writeAtomic(EXPORTED, encoded("an older export"))
    expect(refusedWith(await buildForTestFlight(world, ASKED))).toBe(`Expected one exported IPA under ${EXPORT_DIR}.`)
    expect(await bench.files.kind(IPA)).toEqual({ kind: "missing" })
  })

  test("refuses a generated project made for another Apple team", async () => {
    const { ran, world } = await benched({ ...SETUP, initTeam: "ZZZZZ99999" })
    expect(refusedWith(await buildForTestFlight(world, ASKED))).toBe(
      `${GENERATED}/project.yml names the Apple team ZZZZZ99999 as its DEVELOPMENT_TEAM, and this build is signed for ${TEAM}: see that APPLE_DEVELOPMENT_TEAM reaches tauri ios init, and build again.`,
    )
    expect(ran).toHaveLength(1)
  })

  test("keeps no IPA whose app is not the pinned version and build, not for a device, badly sealed, or signed for another team", async () => {
    const refusals = async (setup: Setup) => {
      const { bench, world } = await benched(setup)
      const why = refusedWith(await buildForTestFlight(world, ASKED))
      expect(await bench.files.kind(IPA)).toEqual({ kind: "missing" })
      return why
    }
    expect(await refusals({ ...SETUP, info: { ...GOOD_INFO, CFBundleShortVersionString: "0.0.0", CFBundleVersion: "41", CFBundleSupportedPlatforms: ["iPhoneSimulator"] } })).toBe(
      `${APP}/Info.plist is not what Tend needs:\n- its version is not ${VERSION_PIN}\n- its build number is not 42\n- it is not built for an iPhone or iPad device`,
    )
    expect(await refusals({ ...SETUP, verifies: false })).toBe(`${APP} is not soundly signed: ${APP}: a sealed resource is missing or invalid`)
    expect(await refusals({ ...SETUP, signedFor: "ZZZZZ99999" })).toBe(`${APP} is signed for the Apple team ZZZZZ99999, and this build is signed for ${TEAM}.`)
    expect(await refusals({ ...SETUP, profile: { ...STORED_PROFILE, ProvisionedDevices: `[\n  "00008110-000A"\n]` } })).toBe(
      `${APP}/embedded.mobileprovision is not an App Store Connect profile for Tend:\n- it lists devices, so it is for development or ad hoc builds`,
    )
    expect(await refusals({ ...SETUP, profile: { ...STORED_PROFILE, ExpirationDate: "2025-12-31T00:00:00Z" } })).toBe(
      `${APP}/embedded.mobileprovision is not an App Store Connect profile for Tend:\n- it expired at 2025-12-31T00:00:00Z`,
    )
  })

  test("reads a profile holding dates and certificate data, which plutil cannot turn into JSON whole, one needed key at a time", async () => {
    const { ran, world } = await benched(SETUP)
    expect(await buildForTestFlight(world, ASKED)).toEqual({ kind: "built", ipa: IPA })
    expect(ran.filter((cmd) => cmd.program === PLUTIL && new TextDecoder().decode(cmd.stdin) === "<plist>the profile</plist>").map((cmd) => cmd.args[0])).toEqual(Array(7).fill("-extract"))
  })

  test("refuses, and keeps no IPA, when plutil cannot read a key for any reason but its absence", async () => {
    for (const unreadable of ["ExpirationDate", "ProvisionedDevices"]) {
      const { bench, world } = await benched({ ...SETUP, unreadable })
      expect(refusedWith(await buildForTestFlight(world, ASKED))).toBe(`${unreadable} could not be read from ${APP}/embedded.mobileprovision: <stdin>: Property List error: Unexpected character b at line 1`)
      expect(await bench.files.kind(IPA)).toEqual({ kind: "missing" })
    }
  })
})

describe("what the embedded provisioning profile must say", () => {
  test("an App Store Connect profile for the app and team, not yet expired, passes", () => {
    expect(profileRefusals(GOOD_PROFILE, TEAM, CONF, NOW)).toEqual([])
    expect(profileRefusals({ ...GOOD_PROFILE, allDevices: "false" }, TEAM, CONF, NOW)).toEqual([])
  })

  test("a profile with none of the needed keys is refused for each", () => {
    const empty: Profile = { expires: null, teams: null, app: null, debuggable: null, testFlight: null, devices: null, allDevices: null }
    expect(profileRefusals(empty, TEAM, CONF, NOW)).toEqual([
      "it does not forbid a debugger (get-task-allow is not false), so it is a development profile",
      `it is not for the Apple team ${TEAM}`,
      `it is not for the app ${TEAM}.dev.tend.window`,
      "it does not allow TestFlight (beta-reports-active)",
      "it names no expiry date",
    ])
  })

  test("each thing that makes it unfit for TestFlight is named", () => {
    expect(profileRefusals({ ...GOOD_PROFILE, debuggable: "true", devices: `["00008110-000A"]`, allDevices: "true" }, TEAM, CONF, NOW)).toEqual([
      "it does not forbid a debugger (get-task-allow is not false), so it is a development profile",
      "it lists devices, so it is for development or ad hoc builds",
      "it provisions all devices, so it is an enterprise profile",
    ])
    expect(profileRefusals({ ...GOOD_PROFILE, teams: `["ZZZZZ99999"]`, app: `${TEAM}.*`, testFlight: "false" }, TEAM, CONF, NOW)).toEqual([
      `it is not for the Apple team ${TEAM}`,
      `it is not for the app ${TEAM}.dev.tend.window`,
      "it does not allow TestFlight (beta-reports-active)",
    ])
    expect(profileRefusals({ ...GOOD_PROFILE, teams: "not json" }, TEAM, CONF, NOW)).toEqual([`it is not for the Apple team ${TEAM}`])
  })

  test("a profile is valid only before its expiry date, and an unreadable date is refused", () => {
    expect(profileRefusals({ ...GOOD_PROFILE, expires: new Date(NOW).toISOString() }, TEAM, CONF, NOW)).toEqual([`it expired at ${new Date(NOW).toISOString()}`])
    expect(profileRefusals({ ...GOOD_PROFILE, expires: new Date(NOW + 1000).toISOString() }, TEAM, CONF, NOW)).toEqual([])
    expect(profileRefusals({ ...GOOD_PROFILE, expires: "next spring" }, TEAM, CONF, NOW)).toEqual(["its expiry date next spring is not a date"])
  })
})
