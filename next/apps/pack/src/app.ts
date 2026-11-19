import { daemonPlace, FIRST_VERSION, versionText } from "../../../packages/world/src/install"
import { succeeded, type Command, type Files, type Output } from "../../../packages/world/src/index"
import { archiveName, MANIFEST, PROGRAM, type Archive, type Manifest, type PackWorld, type Shipped } from "./index"

export const BUILT_PAGE = ".cache/next-app"

export const SHELL = "next/native/shell"

export const WINDOW = "tend-gardens"

export const PLACE = "place.json"

export const SHIPS = "ships"

const CARGO_OUT = ".cache/cargo"

const ICON = "native/tend-shell/icons/icon.icns"

const MAC = "macos-arm64"

const LINUX = "linux-x64"

const HANDED_ON = ["PATH", "HOME", "TMPDIR", "CARGO_HOME", "RUSTUP_HOME"] as const

export type Conf = { readonly name: string; readonly identifier: string }

export type AppAsked = { readonly repo: string; readonly cargo: string | null; readonly codesign: string }

export type Built = { readonly at: string; readonly manifest: Manifest; readonly failed: readonly { readonly folder: string }[] }

export type AppPacked = { readonly kind: "packed"; readonly app: string; readonly manifest: Manifest } | { readonly kind: "refused"; readonly why: string }

export const appName = (conf: Conf): string => `${conf.name}.app`

const decoder = new TextDecoder()

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const wordsOf = (output: Output): string => {
  if (output.exit.kind === "not-started") return output.exit.why
  const said = decoder.decode(output.stderr).trim() || decoder.decode(output.stdout).trim()
  return said.split("\n").slice(-12).join("\n") || `it ended with ${output.exit.kind === "code" ? `code ${output.exit.code}` : `signal ${output.exit.signal}`}`
}

const textOf = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null)

export const confOf = async (files: Pick<Files, "read">, repo: string): Promise<Conf | string> => {
  const path = `${repo}/${SHELL}/tauri.conf.json`
  const read = await files.read(path).then(
    (bytes) => decoder.decode(bytes),
    (error: unknown) => `${path} could not be read: ${String(error)}`,
  )
  try {
    const conf = JSON.parse(read) as { readonly productName?: unknown; readonly identifier?: unknown }
    const name = textOf(conf.productName)
    const identifier = textOf(conf.identifier)
    if (name === null || identifier === null) return `${path} names no productName and identifier`
    return { name, identifier }
  } catch {
    return read.startsWith(path) ? read : `${path} is not JSON`
  }
}

const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

export const BUILD_KEY = "TendBuild"

export const infoPlist = (conf: Conf, build: string): string => {
  const version = versionText(FIRST_VERSION)
  const keys: readonly (readonly [string, string])[] = [
    ["CFBundleDevelopmentRegion", "en"],
    ["CFBundleDisplayName", conf.name],
    ["CFBundleExecutable", WINDOW],
    ["CFBundleIconFile", "icon.icns"],
    ["CFBundleIdentifier", conf.identifier],
    ["CFBundleInfoDictionaryVersion", "6.0"],
    ["CFBundleName", conf.name],
    ["CFBundlePackageType", "APPL"],
    ["CFBundleShortVersionString", version],
    ["CFBundleVersion", version],
    ["LSApplicationCategoryType", "public.app-category.developer-tools"],
    ["LSMinimumSystemVersion", "14.0"],
    [BUILD_KEY, build],
  ]
  const lines = keys.map(([key, value]) => `  <key>${key}</key>\n  <string>${escaped(value)}</string>`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${lines.join("\n")}
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`
}

export const plistValue = (plist: string, key: string): string | null => {
  const found = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)
  return found === null ? null : found[1]!.replaceAll("&quot;", '"').replaceAll("&gt;", ">").replaceAll("&lt;", "<").replaceAll("&amp;", "&")
}

const sha256Of = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

const filesUnder = async (files: Files, folder: string): Promise<readonly string[]> => {
  const found: string[] = []
  for (const path of await files.list(folder)) {
    const kind = (await files.kind(path)).kind
    if (kind === "folder") found.push(...(await filesUnder(files, path)))
    if (kind === "file") found.push(path)
  }
  return found
}

const envOf = (world: PackWorld): readonly (readonly [string, string])[] =>
  HANDED_ON.flatMap((name) => {
    const value = world.env.var(name)
    return value === null ? [] : [[name, value] as const]
  })

export const windowBuild = (repo: string, cargo: string, env: readonly (readonly [string, string])[]): Command => ({
  program: cargo,
  args: ["build", "--release", "--locked", "--manifest-path", `${repo}/${SHELL}/Cargo.toml`, "--target-dir", `${repo}/${CARGO_OUT}`],
  cwd: repo,
  env,
  stdin: new Uint8Array(),
})

const signing = (codesign: string, app: string, args: readonly string[], env: readonly (readonly [string, string])[]): Command => ({ program: codesign, args: [...args, app], cwd: "/", env, stdin: new Uint8Array() })

export const SIGN = ["--force", "--deep", "--sign", "-"] as const

export const VERIFY = ["--verify", "--deep", "--strict"] as const

const refused = (why: string): AppPacked => ({ kind: "refused", why })

export const packApp = async (world: PackWorld, built: Built, asked: AppAsked): Promise<AppPacked> => {
  const { files, processes } = world
  const { at, manifest } = built
  const conf = await confOf(files, asked.repo)
  if (typeof conf === "string") return refused(conf)
  const name = appName(conf)
  if ((await files.kind(`${asked.repo}/${BUILT_PAGE}/index.html`)).kind !== "file") return refused(`The page is not built at ${asked.repo}/${BUILT_PAGE}: run bun run build:next-app, or bun run build:next, which runs it first.`)
  if (asked.cargo === null) return refused(`No Rust toolchain: cargo is not on the PATH, and the window of ${conf.name} is built with it.`)
  const missing = [MAC, LINUX].filter((system) => built.failed.some((failed) => failed.folder === system))
  const linux = manifest.archives.find((archive) => archive.system === LINUX)
  if (missing.length > 0 || linux === undefined) return refused(`${name} holds the Mac's ${PROGRAM} and the Linux archive, and ${missing.length > 0 ? missing.join(" and ") : LINUX} was not built.`)
  const env = envOf(world)
  const window = await processes.run(windowBuild(asked.repo, asked.cargo, env), null)
  if (!succeeded(window)) return refused(`The window of ${conf.name} did not build: ${wordsOf(window)}`)
  const app = `${at}/${name}`
  const contents = `${app}/Contents`
  await files.remove(app)
  await files.writeAtomic(`${contents}/Info.plist`, encoded(infoPlist(conf, manifest.build)))
  await files.writeProgram(`${contents}/MacOS/${WINDOW}`, await files.read(`${asked.repo}/${CARGO_OUT}/release/${WINDOW}`))
  await files.writeProgram(`${contents}/MacOS/${PROGRAM}`, await files.read(`${at}/${MAC}/${PROGRAM}`))
  await files.writeAtomic(`${contents}/Resources/icon.icns`, await files.read(`${asked.repo}/${ICON}`))
  await files.writeAtomic(`${contents}/Resources/${PLACE}`, encoded(`${JSON.stringify(daemonPlace("macos"), null, 2)}\n`))
  for (const shipped of manifest.files.filter((file) => file.path.startsWith("code/"))) await files.writeAtomic(`${contents}/Resources/${shipped.path}`, await files.read(`${at}/${shipped.path}`))
  const archive = archiveName(LINUX)
  await files.writeAtomic(`${contents}/Resources/${SHIPS}/${archive}`, await files.read(`${at}/${linux.path}`))
  const ships: Manifest = { build: manifest.build, files: [], archives: [{ ...linux, path: archive } satisfies Archive] }
  await files.writeAtomic(`${contents}/Resources/${SHIPS}/${MANIFEST}`, encoded(`${JSON.stringify(ships, null, 2)}\n`))
  const signed = await processes.run(signing(asked.codesign, app, SIGN, env), null)
  if (!succeeded(signed)) return refused(`${name} was not signed: ${wordsOf(signed)}`)
  const verified = await processes.run(signing(asked.codesign, app, VERIFY, env), null)
  if (!succeeded(verified)) return refused(`${name} was signed, and codesign --verify --deep --strict refused it: ${wordsOf(verified)}`)
  const held: Shipped[] = []
  for (const path of await filesUnder(files, app)) {
    const bytes = await files.read(path)
    held.push({ path: path.slice(at.length + 1), bytes: bytes.length, sha256: sha256Of(bytes) })
  }
  const listed: Manifest = { ...manifest, files: [...manifest.files, ...held].sort((one, other) => one.path.localeCompare(other.path)) }
  await files.writeAtomic(`${at}/${MANIFEST}`, encoded(`${JSON.stringify(listed, null, 2)}\n`))
  return { kind: "packed", app, manifest: listed }
}
