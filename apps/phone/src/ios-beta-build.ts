import type { Conf } from "../../pack/src/app"
import { outputWords, succeeded, type Clock, type Output } from "../../../packages/world/src/index"
import { VERSION_PIN } from "../../../packages/world/src/install"
import { refused, type Found, type Refused } from "./answers"
import { appRefusal, bulleted, GENERATED, listOf, preparedProject, unmet, type AppTools, type PhoneWorld } from "./build"

export type BetaWorld = PhoneWorld & { readonly clock: Pick<Clock, "now"> }

export type BetaAsked = AppTools & {
  readonly repo: string
  readonly build: string
  readonly node: string | null
  readonly xcodegen: string | null
  readonly unzip: string
  readonly security: string
}

export type Beta = { readonly kind: "built"; readonly ipa: string } | Refused

const IPA_FOLDER = ".cache/tend/phone/ios"

export const IPA = `${IPA_FOLDER}/Tend.ipa`

const UNPACKED = ".cache/phone/ipa"

const DEVICE_TARGET = "aarch64"

const DEVICE_BUILD = `${GENERATED}/build/arm64`

const EXPORT_METHOD = "app-store-connect"

const DISTRIBUTION = "Apple Distribution"

const DEVICE_PLATFORM = "iPhoneOS"

const BUILD_NUMBER = /^[1-9][0-9]*$/

const TEAM_NAME = "APPLE_DEVELOPMENT_TEAM"

const PROFILE_NAME = "APPLE_PROVISIONING_PROFILE"

const TEAM_LINE = /^([ \t]*)DEVELOPMENT_TEAM[ \t]*:[ \t]*["']?([^"'\s]*)["']?[ \t]*$/gm

const SIGNING_LINE = /^[ \t]*"?(CODE_SIGN_STYLE|CODE_SIGN_IDENTITY\[sdk=iphoneos\*\]|PROVISIONING_PROFILE_SPECIFIER\[sdk=iphoneos\*\])"?[ \t]*:.*\n/gm

export const signedProject = (project: string, team: string, profile: string): string | null => {
  const unsigned = project.replace(SIGNING_LINE, "")
  const line = [...unsigned.matchAll(TEAM_LINE)].find((found) => found[2] === team)
  if (line === undefined) return null
  const end = line.index + line[0].length
  const settings = ["CODE_SIGN_STYLE: Manual", `"CODE_SIGN_IDENTITY[sdk=iphoneos*]": ${JSON.stringify(DISTRIBUTION)}`, `"PROVISIONING_PROFILE_SPECIFIER[sdk=iphoneos*]": ${JSON.stringify(profile)}`]
  return `${unsigned.slice(0, end)}${settings.map((setting) => `\n${line[1]}${setting}`).join("")}${unsigned.slice(end)}`
}

const releaseRefusals =
  (build: string) =>
  (info: Record<string, unknown>): readonly string[] =>
    unmet([
      [info.CFBundleShortVersionString === VERSION_PIN, `its version is not ${VERSION_PIN}`],
      [info.CFBundleVersion === build, `its build number is not ${build}`],
      [listOf(info.CFBundleSupportedPlatforms).includes(DEVICE_PLATFORM), "it is not built for an iPhone or iPad device"],
    ])

const PROFILE_KEYS = {
  expires: ["ExpirationDate", "raw"],
  teams: ["TeamIdentifier", "json"],
  app: ["Entitlements.application-identifier", "raw"],
  debuggable: ["Entitlements.get-task-allow", "raw"],
  testFlight: ["Entitlements.beta-reports-active", "raw"],
  devices: ["ProvisionedDevices", "json"],
  allDevices: ["ProvisionsAllDevices", "raw"],
} as const

export type Profile = { readonly [field in keyof typeof PROFILE_KEYS]: string | null }

const ABSENT = "No value at that key path"

const teamsIn = (teams: string | null): readonly unknown[] => {
  if (teams === null) return []
  try {
    return listOf(JSON.parse(teams))
  } catch {
    return []
  }
}

const expiryRefusals = (expires: string | null, now: number): readonly string[] => {
  if (expires === null) return ["it names no expiry date"]
  const at = Date.parse(expires)
  if (Number.isNaN(at)) return [`its expiry date ${expires} is not a date`]
  return at > now ? [] : [`it expired at ${expires}`]
}

export const profileRefusals = (profile: Profile, team: string, conf: Conf, now: number): readonly string[] => {
  const app = `${team}.${conf.identifier}`
  const unfit = unmet([
    [profile.debuggable === "false", "it does not forbid a debugger (get-task-allow is not false), so it is a development profile"],
    [profile.devices === null, "it lists devices, so it is for development or ad hoc builds"],
    [profile.allDevices === null || profile.allDevices === "false", "it provisions all devices, so it is an enterprise profile"],
    [teamsIn(profile.teams).includes(team), `it is not for the Apple team ${team}`],
    [profile.app === app, `it is not for the app ${app}`],
    [profile.testFlight === "true", "it does not allow TestFlight (beta-reports-active)"],
  ])
  return [...unfit, ...expiryRefusals(profile.expires, now)]
}

type Extract = (key: string, format: "raw" | "json") => Promise<Output>

const profileOf = async (extract: Extract, embedded: string): Promise<Found<Profile>> => {
  const fields: [string, string | null][] = []
  for (const [field, [key, format]] of Object.entries(PROFILE_KEYS)) {
    const read = await extract(key, format)
    const held = succeeded(read)
    if (!held && !outputWords(read).includes(ABSENT)) return refused(`${key} could not be read from ${embedded}: ${outputWords(read)}`)
    fields.push([field, held ? new TextDecoder().decode(read.stdout).trim() : null])
  }
  return { kind: "found", value: Object.fromEntries(fields) as Profile }
}

const setIn = (world: PhoneWorld, name: string): string | null => {
  const value = world.env.var(name)
  return value === "" ? null : value
}

export const buildForTestFlight = async (world: BetaWorld, asked: BetaAsked): Promise<Beta> => {
  const { files, processes } = world
  const { repo, build } = asked
  if (!BUILD_NUMBER.test(build)) return refused(`${JSON.stringify(build)} is not a build number: give a positive whole number, higher than the last one sent to App Store Connect.`)
  const team = setIn(world, TEAM_NAME)
  if (team === null) return refused(`${TEAM_NAME} is not set, and a TestFlight build is signed with it.`)
  const profile = setIn(world, PROFILE_NAME)
  if (profile === null) return refused(`${PROFILE_NAME} is not set, and a TestFlight build is signed with it.`)
  const xcodegen = asked.xcodegen
  if (xcodegen === null) return refused("The Xcode project is made again by xcodegen, and xcodegen is not on the PATH.")
  const ipa = `${repo}/${IPA}`
  const unpacked = `${repo}/${UNPACKED}`
  await files.remove(ipa)
  await files.remove(unpacked)
  const signing = { kind: "team", team } as const
  const prepared = await preparedProject(world, { repo, node: asked.node, pageBuiltBy: "run bun run build:page first." }, signing)
  if (prepared.kind === "refused") return prepared
  const { conf, env, run } = prepared
  const tool = (program: string, args: readonly string[], cwd: string, stdin: Uint8Array) => processes.run({ program, args, cwd, env, stdin }, null)
  const exported = `${repo}/${DEVICE_BUILD}/${conf.name}.ipa`
  await files.remove(exported)
  const project = `${repo}/${GENERATED}/project.yml`
  const signed = signedProject(new TextDecoder().decode(await files.read(project)), team, profile)
  if (signed === null) return refused(`${project} has no DEVELOPMENT_TEAM line for ${team} to sign beside: the Tauri template moved, and apps/phone/src/ios-beta-build.ts must follow it.`)
  await files.writeAtomic(project, new TextEncoder().encode(signed))
  const generated = await tool(xcodegen, ["generate", "--spec", "project.yml"], `${repo}/${GENERATED}`, new Uint8Array())
  if (!succeeded(generated)) return refused(`The signed Xcode project was not made: ${outputWords(generated)}`)
  const release = JSON.stringify({ version: VERSION_PIN, bundle: { iOS: { bundleVersion: build } } })
  const built = await run(["ios", "build", "--target", DEVICE_TARGET, "--export-method", EXPORT_METHOD, "--config", release, "--ci"])
  if (!succeeded(built)) return refused(`The app did not build for TestFlight: ${outputWords(built)}`)
  if ((await files.kind(exported)).kind !== "file") return refused(`Tauri exported no IPA at ${exported}.`)
  const opened = await tool(asked.unzip, ["-q", exported, "-d", unpacked], repo, new Uint8Array())
  if (!succeeded(opened)) return refused(`${exported} could not be opened: ${outputWords(opened)}`)
  const app = `${unpacked}/Payload/${conf.name}.app`
  const sealed = await tool(asked.codesign, ["--verify", "--deep", "--strict", app], repo, new Uint8Array())
  if (!succeeded(sealed)) return refused(`${app} is not soundly signed: ${outputWords(sealed)}`)
  const wrong = await appRefusal(world, asked, { cwd: repo, app, conf, env }, signing, releaseRefusals(build))
  if (wrong !== null) return wrong
  const embedded = `${app}/embedded.mobileprovision`
  const decoded = await tool(asked.security, ["cms", "-D", "-i", embedded], repo, new Uint8Array())
  if (!succeeded(decoded)) return refused(`${embedded} could not be read: ${outputWords(decoded)}`)
  const profileRead = await profileOf((key, format) => tool(asked.plutil, ["-extract", key, format, "-o", "-", "-"], repo, decoded.stdout), embedded)
  if (profileRead.kind === "refused") return profileRead
  const refusals = profileRefusals(profileRead.value, team, conf, world.clock.now())
  if (refusals.length > 0) return refused(bulleted(`${embedded} is not an App Store Connect profile for ${conf.name}`, refusals))
  await files.createDirAll(`${repo}/${IPA_FOLDER}`)
  await files.rename(exported, ipa)
  return { kind: "built", ipa }
}
