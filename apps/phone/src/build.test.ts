import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld, type FakeWorld } from "../../../packages/world/src/fake"
import type { Command, Output, Processes } from "../../../packages/world/src/index"
import { buildForSimulator, infoRefusals, type BuildAsked, type PhoneWorld } from "./build"

const REPO = "/checkout"
const NODE = "/usr/local/bin/node"
const PLUTIL = "/usr/bin/plutil"
const CODESIGN = "/usr/bin/codesign"
const SHELL = `${REPO}/native/shell`
const CLI = `${REPO}/node_modules/@tauri-apps/cli/tauri.js`
const GENERATED = `${SHELL}/gen/apple`
const APP_ICONS = `${GENERATED}/Assets.xcassets/AppIcon.appiconset`
const SCRATCH_ICONS = `${REPO}/.cache/phone/icons`
const APP = `${GENERATED}/build/arm64-sim/Tend Gardens.app`
const ASKED: BuildAsked = { repo: REPO, node: NODE, plutil: PLUTIL, codesign: CODESIGN }
const ENV = [["PATH", "/usr/bin:/bin"], ["HOME", "/Users/someone"], ["USER", "someone"], ["npm_execpath", "/Users/someone/.bun/bin/bun"], ["npm_lifecycle_event", "build:phone-sim"], ["APPLE_DEVELOPMENT_TEAM", "ABCDE12345"]] as const
const PROJECT = `name: tend-gardens
targets:
  tend-gardens_iOS:
    preBuildScripts:
      - script: node tauri ios xcode-script -v --platform \${PLATFORM_DISPLAY_NAME:?}
`

const GOOD_INFO = {
  CFBundleIdentifier: "dev.tend.gardens",
  CFBundleName: "Tend Gardens",
  CFBundleURLTypes: [{ CFBundleURLName: "dev.tend.gardens", CFBundleURLSchemes: ["tend-gardens"] }],
  NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
  UIDeviceFamily: [1, 2],
  "UISupportedInterfaceOrientations~ipad": ["UIInterfaceOrientationPortrait", "UIInterfaceOrientationPortraitUpsideDown", "UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"],
}

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const said = (stdout: string, code: number, stderr: string): Output => ({ exit: { kind: "code", code }, stdout: encoded(stdout), stderr: encoded(stderr) })

type Fails = { readonly init: boolean; readonly build: boolean }

type Bench = { readonly bench: FakeWorld; readonly world: PhoneWorld; readonly ran: Command[] }

type Setup = { readonly fails: Fails; readonly plist: string; readonly project: string; readonly signedFor: string }

const SETUP: Setup = { fails: { init: false, build: false }, plist: JSON.stringify(GOOD_INFO), project: PROJECT, signedFor: "not set" }

const benched = async (setup: Setup): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START)
  for (const [name, value] of ENV) bench.env.set(name, value)
  const write = (path: string, text: string) => bench.files.writeAtomic(path, encoded(text))
  await write(`${SHELL}/tauri.conf.json`, JSON.stringify({ productName: "Tend Gardens", identifier: "dev.tend.gardens" }))
  await write(`${REPO}/.cache/gardens/page/index.html`, "<!doctype html>")
  await write(`${SHELL}/icons/icon.png`, "the leaf")
  await write(CLI, "the Tauri CLI")
  const ran: Command[] = []
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd) => {
      ran.push(cmd)
      const [first, second] = cmd.args
      if (cmd.program === PLUTIL) return said(setup.plist, 0, "")
      if (cmd.program === CODESIGN) return said("", 0, `Executable=${APP}/Tend Gardens\nIdentifier=dev.tend.gardens\nSignature=adhoc\nTeamIdentifier=${setup.signedFor}\n`)
      if (first !== CLI) return said("", 127, `${cmd.program} was not expected`)
      if (second === "ios" && cmd.args[2] === "init") {
        if (setup.fails.init) return said("", 1, "xcodegen is missing")
        await write(`${GENERATED}/project.yml`, setup.project)
        await write(`${APP_ICONS}/Contents.json`, "{}")
        await write(`${APP_ICONS}/AppIcon-60x60@3x.png`, "the Tauri logo")
        return said("Project generated successfully!", 0, "")
      }
      if (second === "icon") {
        await write(`${SCRATCH_ICONS}/ios/AppIcon-60x60@3x.png`, "the leaf at 180")
        await write(`${SCRATCH_ICONS}/ios/AppIcon-76x76@2x.png`, "the leaf at 152")
        await write(`${SCRATCH_ICONS}/icon.icns`, "a Mac icon")
        return said("", 0, "")
      }
      if (setup.fails.build) return said("", 1, "error[E0425]: cannot find value `x` in this scope")
      if ((await bench.files.kind(APP)).kind !== "missing") return said("", 1, `failed to rename app ${APP}: Directory not empty (os error 66)`)
      await write(`${APP}/Info.plist`, "binary plist")
      return said(`Finished 1 iOS Bundle at:\n    ${APP}`, 0, "")
    },
  }
  return { bench, world: { files: bench.files, processes, env: bench.env }, ran }
}

const read = async (bench: FakeWorld, path: string): Promise<string> => new TextDecoder().decode(await bench.files.read(path))

const refusedWith = (answer: Awaited<ReturnType<typeof buildForSimulator>>): string => {
  if (answer.kind !== "refused") throw new Error(`expected a refusal, and it was ${answer.kind}`)
  return answer.why
}

describe("the build for the iOS simulator", () => {
  test("makes the Xcode project, gives it Tend's icon, builds for the simulator, reads the Info.plist, and answers where the app is", async () => {
    const { ran, world } = await benched(SETUP)
    const answer = await buildForSimulator(world, ASKED)
    expect(answer).toEqual({ kind: "built", app: APP })
    expect(ran.map((cmd) => [cmd.program, ...cmd.args])).toEqual([
      [NODE, CLI, "ios", "init", "--ci"],
      [NODE, CLI, "icon", `${SHELL}/icons/icon.png`, "--output", SCRATCH_ICONS, "--ios-color", "#F8F5EE"],
      [NODE, CLI, "ios", "build", "--debug", "--target", "aarch64-sim", "--ci"],
      [PLUTIL, "-convert", "json", "-o", "-", `${APP}/Info.plist`],
      [CODESIGN, "-dv", APP],
    ])
    expect(ran.slice(0, 3).map((cmd) => cmd.cwd)).toEqual([SHELL, SHELL, SHELL])
  })

  test("hands on who runs it, for xcodegen, and no package manager's words and no Apple team, so the project calls the CLI and nothing is signed for a team", async () => {
    const { ran, world } = await benched(SETUP)
    await buildForSimulator(world, ASKED)
    for (const cmd of ran) expect(cmd.env).toEqual([["PATH", "/usr/bin:/bin"], ["HOME", "/Users/someone"], ["USER", "someone"]])
  })

  test("gives the generated project the tauri launcher its build phase calls, and Tend's icon in place of Tauri's", async () => {
    const { bench, world } = await benched(SETUP)
    await buildForSimulator(world, ASKED)
    expect(await read(bench, `${GENERATED}/tauri`)).toBe(`#!/usr/bin/env node\nimport(${JSON.stringify(CLI)})\n`)
    expect(await read(bench, `${APP_ICONS}/AppIcon-60x60@3x.png`)).toBe("the leaf at 180")
    expect(await read(bench, `${APP_ICONS}/AppIcon-76x76@2x.png`)).toBe("the leaf at 152")
    expect(await read(bench, `${APP_ICONS}/Contents.json`)).toBe("{}")
    expect(await bench.files.kind(`${APP_ICONS}/icon.icns`)).toEqual({ kind: "missing" })
  })

  test("building again patches the project as building once did, and replaces the app the first build made", async () => {
    const { bench, world } = await benched(SETUP)
    await buildForSimulator(world, ASKED)
    const paths = [`${GENERATED}/tauri`, `${GENERATED}/project.yml`, ...(await bench.files.list(APP_ICONS))]
    const once = await Promise.all(paths.map((path) => read(bench, path)))
    expect(await buildForSimulator(world, ASKED)).toEqual({ kind: "built", app: APP })
    expect(await bench.files.list(APP_ICONS)).toEqual(paths.slice(2))
    expect(await Promise.all(paths.map((path) => read(bench, path)))).toEqual(once)
  })

  test("refuses, before any build, a page that is not built, a CLI that is not installed, or no node", async () => {
    const unbuilt = await benched(SETUP)
    await unbuilt.bench.files.remove(`${REPO}/.cache/gardens/page/index.html`)
    expect(refusedWith(await buildForSimulator(unbuilt.world, ASKED))).toBe(`The page is not built at ${REPO}/.cache/gardens/page: run bun run build:phone-sim, which builds it first.`)
    const uninstalled = await benched(SETUP)
    await uninstalled.bench.files.remove(CLI)
    expect(refusedWith(await buildForSimulator(uninstalled.world, ASKED))).toBe(`The Tauri CLI is not at ${CLI}: run bun install.`)
    const nodeless = await benched(SETUP)
    expect(refusedWith(await buildForSimulator(nodeless.world, { ...ASKED, node: null }))).toBe("The Tauri CLI runs on Node, and node is not on the PATH.")
    for (const bench of [unbuilt, uninstalled, nodeless]) expect(bench.ran).toEqual([])
  })

  test("refuses a generated project whose build phase no longer calls node tauri, rather than patch the wrong thing", async () => {
    const { bench, ran, world } = await benched({ ...SETUP, project: PROJECT.replace("node tauri ios", "bun tauri ios") })
    expect(refusedWith(await buildForSimulator(world, ASKED))).toBe(
      `${GENERATED}/project.yml no longer builds its Rust code with "node tauri ios xcode-script", so the launcher Tend gives it would not be called: the Tauri template moved, and apps/phone/src/build.ts must follow it.`,
    )
    expect(ran).toHaveLength(1)
    expect(await bench.files.kind(`${GENERATED}/tauri`)).toEqual({ kind: "missing" })
  })

  test("refuses a generated project that names an Apple team, before a build could reach a keychain", async () => {
    const teamed = `${PROJECT}settings:\n  base:\n    DEVELOPMENT_TEAM: ABCDE12345\n`
    const { ran, world } = await benched({ ...SETUP, project: teamed })
    expect(refusedWith(await buildForSimulator(world, ASKED))).toBe(
      `${GENERATED}/project.yml names the Apple team ABCDE12345 as its DEVELOPMENT_TEAM, and a simulator build is made for none: see that neither APPLE_DEVELOPMENT_TEAM nor bundle.iOS.developmentTeam is set, and build again.`,
    )
    expect(ran).toHaveLength(1)
    const unnamed = await benched({ ...SETUP, project: `${PROJECT}settings:\n  base:\n    DEVELOPMENT_TEAM: ""\n` })
    expect(await buildForSimulator(unnamed.world, ASKED)).toEqual({ kind: "built", app: APP })
  })

  test("refuses an app whose signature names an Apple team", async () => {
    const { world } = await benched({ ...SETUP, signedFor: "ABCDE12345" })
    expect(refusedWith(await buildForSimulator(world, ASKED))).toBe(`${APP} is signed for the Apple team ABCDE12345, and a simulator build is signed for none.`)
  })

  test("refuses an Info.plist that plutil did not hand back as JSON", async () => {
    const { world } = await benched({ ...SETUP, plist: "plutil: Property List error" })
    expect(refusedWith(await buildForSimulator(world, ASKED))).toBe(`${APP}/Info.plist, as plutil read it, is not JSON`)
  })

  test("says in words a project that was not made and a build that failed", async () => {
    const init = await benched({ ...SETUP, fails: { init: true, build: false } })
    expect(refusedWith(await buildForSimulator(init.world, ASKED))).toBe("The Xcode project was not made: xcodegen is missing")
    const build = await benched({ ...SETUP, fails: { init: false, build: true } })
    expect(refusedWith(await buildForSimulator(build.world, ASKED))).toBe("The app did not build for the simulator: error[E0425]: cannot find value `x` in this scope")
  })

  test("refuses a built app whose Info.plist lacks what the app needs or holds what it must not", async () => {
    const { world } = await benched({ ...SETUP, plist: JSON.stringify({ ...GOOD_INFO, NSCameraUsageDescription: "Scan the code" }) })
    expect(refusedWith(await buildForSimulator(world, ASKED))).toBe(
      `${APP}/Info.plist is not what Tend Gardens needs:\n- it asks for a permission with NSCameraUsageDescription, and the phone app asks for none (a pairing link is opened by the phone's own camera): remove it`,
    )
  })
})

describe("what the built Info.plist must say", () => {
  const CONF = { name: "Tend Gardens", identifier: "dev.tend.gardens" }

  test("the app's Info.plist as built passes", () => {
    expect(infoRefusals(GOOD_INFO, CONF)).toEqual([])
  })

  test("each thing the app needs is named when it is missing", () => {
    expect(infoRefusals({ UIDeviceFamily: [1, 2] }, CONF)).toEqual([
      "its bundle id is not dev.tend.gardens",
      "its name is not Tend Gardens",
      "it does not register the tend-gardens link, so a pairing link would not open it",
      "it does not allow local networking, so the simulator could not reach a relay on this Mac",
      "it does not let the iPad turn to UIInterfaceOrientationPortrait, UIInterfaceOrientationLandscapeLeft, UIInterfaceOrientationLandscapeRight",
    ])
    expect(infoRefusals({ ...GOOD_INFO, CFBundleIdentifier: "dev.michiadas.tend.mobile" }, CONF)).toEqual(["its bundle id is not dev.tend.gardens"])
    expect(infoRefusals({ ...GOOD_INFO, CFBundleURLTypes: [{ CFBundleURLSchemes: ["tend"] }] }, CONF)).toEqual(["it does not register the tend-gardens link, so a pairing link would not open it"])
    expect(infoRefusals({ ...GOOD_INFO, NSAppTransportSecurity: { NSAllowsLocalNetworking: false } }, CONF)).toEqual(["it does not allow local networking, so the simulator could not reach a relay on this Mac"])
    expect(infoRefusals({ ...GOOD_INFO, UIDeviceFamily: [1] }, CONF)).toEqual(["it is not built for both the iPhone and the iPad"])
    expect(infoRefusals({ ...GOOD_INFO, "UISupportedInterfaceOrientations~ipad": ["UIInterfaceOrientationPortrait"] }, CONF)).toEqual([
      "it does not let the iPad turn to UIInterfaceOrientationLandscapeLeft, UIInterfaceOrientationLandscapeRight",
    ])
  })

  test("each thing it must not hold is named", () => {
    const transport = (key: string, value: unknown) => infoRefusals({ ...GOOD_INFO, NSAppTransportSecurity: { NSAllowsLocalNetworking: true, [key]: value } }, CONF)
    const besides = (key: string) => [`its App Transport Security holds ${key}, and it may allow local networking only`]
    for (const key of ["NSAllowsArbitraryLoads", "NSAllowsArbitraryLoadsInWebContent", "NSAllowsArbitraryLoadsForMedia"]) expect(transport(key, true)).toEqual(besides(key))
    expect(transport("NSAllowsArbitraryLoads", false)).toEqual(besides("NSAllowsArbitraryLoads"))
    expect(transport("NSExceptionDomains", { "example.com": { NSExceptionAllowsInsecureHTTPLoads: true } })).toEqual(besides("NSExceptionDomains"))
    for (const key of ["NSCameraUsageDescription", "NSLocalNetworkUsageDescription", "NSMicrophoneUsageDescription", "NSPhotoLibraryAddUsageDescription"]) {
      expect(infoRefusals({ ...GOOD_INFO, [key]: "x" }, CONF)).toEqual([`it asks for a permission with ${key}, and the phone app asks for none (a pairing link is opened by the phone's own camera): remove it`])
    }
    expect(infoRefusals({ ...GOOD_INFO, UIBackgroundModes: ["remote-notification"] }, CONF)).toEqual(["it asks to run in the background with UIBackgroundModes, and the phone app has nothing to do there: remove it"])
  })

  test("an Info.plist that is not a dictionary is refused whole", () => {
    expect(infoRefusals([1, 2], CONF)).toEqual(["it is not a dictionary"])
  })
})
