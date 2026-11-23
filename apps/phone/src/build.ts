import { BUILT_PAGE, confOf, SHELL, type Conf } from "../../pack/src/app"
import { handedOn, nameOf, outputWords, succeeded, type Command, type Env, type Files, type Processes } from "../../../packages/world/src/index"

export type PhoneWorld = { readonly files: Files; readonly processes: Processes; readonly env: Env }

export type BuildAsked = { readonly repo: string; readonly node: string | null; readonly plutil: string; readonly codesign: string }

export type Built = { readonly kind: "built"; readonly app: string } | { readonly kind: "refused"; readonly why: string }

export const SCHEME = "tend-gardens"

export const TAURI_CLI = "node_modules/@tauri-apps/cli/tauri.js"

export const GENERATED = `${SHELL}/gen/apple`

const PROJECT = `${GENERATED}/project.yml`

const LAUNCHER = `${GENERATED}/tauri`

const RUST_PHASE = "node tauri ios xcode-script"

const APP_ICONS = `${GENERATED}/Assets.xcassets/AppIcon.appiconset`

const ICON = `${SHELL}/icons/icon.png`

const ICON_GROUND = "#F8F5EE"

const SCRATCH_ICONS = ".cache/phone/icons"

const SIMULATOR_TARGET = "aarch64-sim"

const SIMULATOR_BUILD = `${GENERATED}/build/arm64-sim`

export const HANDED_ON = ["PATH", "HOME", "USER", "TMPDIR", "DEVELOPER_DIR", "CARGO_HOME", "RUSTUP_HOME"] as const

const BOTH_FAMILIES = [1, 2] as const

const LOCAL_NETWORKING = "NSAllowsLocalNetworking"

const IPAD_TURNS = ["UIInterfaceOrientationPortrait", "UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"] as const

const PERMISSION = /^NS.*UsageDescription$/

const PROJECT_TEAM = /^\s*DEVELOPMENT_TEAM\s*:\s*["']?([^"'\s]*)["']?\s*$/gm

const SIGNED_TEAM = /^TeamIdentifier=(.*)$/m

const NO_TEAM = "not set"

export const appOf = (repo: string, conf: Conf): string => `${repo}/${SIMULATOR_BUILD}/${conf.name}.app`

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const refused = (why: string): Built => ({ kind: "refused", why })

const recordOf = (value: unknown): Record<string, unknown> | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null)

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

const registers = (info: Record<string, unknown>, scheme: string): boolean =>
  listOf(info.CFBundleURLTypes).some((type) => listOf(recordOf(type)?.CFBundleURLSchemes).includes(scheme))

export const infoRefusals = (plist: unknown, conf: Conf): readonly string[] => {
  const info = recordOf(plist)
  if (info === null) return ["it is not a dictionary"]
  const transport = recordOf(info.NSAppTransportSecurity) ?? {}
  const needs: readonly (readonly [boolean, string])[] = [
    [info.CFBundleIdentifier === conf.identifier, `its bundle id is not ${conf.identifier}`],
    [info.CFBundleName === conf.name, `its name is not ${conf.name}`],
    [registers(info, SCHEME), `it does not register the ${SCHEME} link, so a pairing link would not open it`],
    [transport[LOCAL_NETWORKING] === true, "it does not allow local networking, so the simulator could not reach a relay on this Mac"],
    [BOTH_FAMILIES.every((family) => listOf(info.UIDeviceFamily).includes(family)), "it is not built for both the iPhone and the iPad"],
    [!("UIBackgroundModes" in info), "it asks to run in the background with UIBackgroundModes, and the phone app has nothing to do there: remove it"],
  ]
  const unturned = IPAD_TURNS.filter((turn) => !listOf(info["UISupportedInterfaceOrientations~ipad"]).includes(turn))
  const turns = unturned.length === 0 ? [] : [`it does not let the iPad turn to ${unturned.join(", ")}`]
  const permissions = Object.keys(info)
    .filter((key) => PERMISSION.test(key))
    .map((key) => `it asks for a permission with ${key}, and the phone app asks for none (a pairing link is opened by the phone's own camera): remove it`)
  const transported = Object.keys(transport).filter((key) => key !== LOCAL_NETWORKING).map((key) => `its App Transport Security holds ${key}, and it may allow local networking only`)
  return [...needs.flatMap(([held, why]) => (held ? [] : [why])), ...turns, ...transported, ...permissions]
}

const tauri = (node: string, cli: string, cwd: string, args: readonly string[], env: Command["env"]): Command => ({ program: node, args: [cli, ...args], cwd, env, stdin: new Uint8Array() })

const launcherOf = (cli: string): string => `#!/usr/bin/env node\nimport(${JSON.stringify(cli)})\n`

const teamIn = (project: string): string | null => [...project.matchAll(PROJECT_TEAM)].map((found) => found[1]!).find((team) => team !== "") ?? null

const withLauncher = async (files: Files, repo: string, cli: string): Promise<string | null> => {
  const project = new TextDecoder().decode(await files.read(`${repo}/${PROJECT}`))
  const team = teamIn(project)
  if (team !== null) return `${repo}/${PROJECT} names the Apple team ${team} as its DEVELOPMENT_TEAM, and a simulator build is made for none: see that neither APPLE_DEVELOPMENT_TEAM nor bundle.iOS.developmentTeam is set, and build again.`
  if (!project.includes(RUST_PHASE)) return `${repo}/${PROJECT} no longer builds its Rust code with "${RUST_PHASE}", so the launcher Tend gives it would not be called: the Tauri template moved, and apps/phone/src/build.ts must follow it.`
  await files.writeAtomic(`${repo}/${LAUNCHER}`, encoded(launcherOf(cli)))
  return null
}

const withTendIcons = async (files: Files, repo: string): Promise<void> => {
  for (const icon of await files.list(`${repo}/${SCRATCH_ICONS}/ios`)) await files.writeAtomic(`${repo}/${APP_ICONS}/${nameOf(icon)}`, await files.read(icon))
}

export const buildForSimulator = async (world: PhoneWorld, asked: BuildAsked): Promise<Built> => {
  const { files, processes } = world
  const { repo } = asked
  const shell = `${repo}/${SHELL}`
  const cli = `${repo}/${TAURI_CLI}`
  if ((await files.kind(`${repo}/${BUILT_PAGE}/index.html`)).kind !== "file") return refused(`The page is not built at ${repo}/${BUILT_PAGE}: run bun run build:phone-sim, which builds it first.`)
  if ((await files.kind(cli)).kind !== "file") return refused(`The Tauri CLI is not at ${cli}: run bun install.`)
  const node = asked.node
  if (node === null) return refused("The Tauri CLI runs on Node, and node is not on the PATH.")
  const conf = await confOf(files, repo)
  if (typeof conf === "string") return refused(conf)
  const env = handedOn(world.env, HANDED_ON)
  const run = (args: readonly string[]) => processes.run(tauri(node, cli, shell, args, env), null)
  const made = await run(["ios", "init", "--ci"])
  if (!succeeded(made)) return refused(`The Xcode project was not made: ${outputWords(made)}`)
  const drifted = await withLauncher(files, repo, cli)
  if (drifted !== null) return refused(drifted)
  const drawn = await run(["icon", `${repo}/${ICON}`, "--output", `${repo}/${SCRATCH_ICONS}`, "--ios-color", ICON_GROUND])
  if (!succeeded(drawn)) return refused(`Tend's icon was not drawn for the phone: ${outputWords(drawn)}`)
  await withTendIcons(files, repo)
  const app = appOf(repo, conf)
  await files.remove(app)
  const built = await run(["ios", "build", "--debug", "--target", SIMULATOR_TARGET, "--ci"])
  if (!succeeded(built)) return refused(`The app did not build for the simulator: ${outputWords(built)}`)
  const read = await processes.run({ program: asked.plutil, args: ["-convert", "json", "-o", "-", `${app}/Info.plist`], cwd: repo, env, stdin: new Uint8Array() }, null)
  if (!succeeded(read)) return refused(`${app}/Info.plist could not be read: ${outputWords(read)}`)
  const plist = ((): unknown => {
    try {
      return JSON.parse(new TextDecoder().decode(read.stdout)) as unknown
    } catch {
      return null
    }
  })()
  const refusals = infoRefusals(plist, conf)
  if (refusals.length > 0) return refused(`${app}/Info.plist is not what ${conf.name} needs:\n${refusals.map((why) => `- ${why}`).join("\n")}`)
  const signature = await processes.run({ program: asked.codesign, args: ["-dv", app], cwd: repo, env, stdin: new Uint8Array() }, null)
  if (!succeeded(signature)) return refused(`The signature of ${app} could not be read: ${outputWords(signature)}`)
  const signedFor = SIGNED_TEAM.exec(new TextDecoder().decode(signature.stderr))?.[1] ?? null
  if (signedFor === null) return refused(`codesign did not say which Apple team ${app} is signed for.`)
  if (signedFor !== NO_TEAM) return refused(`${app} is signed for the Apple team ${signedFor}, and a simulator build is signed for none.`)
  return { kind: "built", app }
}
