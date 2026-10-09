import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  installLocalUpdates,
  launchAgentDocument,
  processLocalChannelHost,
  releaseLocal,
  serveUpdates,
  testMode,
  type Command,
  type LocalChannelHost,
  type LocalManifest,
} from "./local-channel"
import { signer } from "./test-signer"

const scratch: string[] = []
afterEach(async () => {
  for (const directory of scratch.splice(0)) await rm(directory, { recursive: true, force: true })
})

type Script = {
  bun: string
  bunVersion: string
  digest: string
  built: string
  receiptCommit: string
  changed: readonly string[]
  untracked: readonly string[]
  signedBy: "committed key" | "another key"
}

const BUN = "/opt/homebrew/bin/bun"

const fixture = async (overrides: Partial<Script> & { environment?: Record<string, string | undefined> } = {}) => {
  const base = await mkdtemp(join(tmpdir(), "tend-local-channel-"))
  scratch.push(base)
  const root = join(base, "worktree")
  const main = join(base, "main")
  const script: Script = {
    bun: BUN, bunVersion: "1.4.2", digest: "0123456789ab", built: "0123456789ab",
    receiptCommit: "c0ffee", changed: [], untracked: [], signedBy: "committed key", ...overrides,
  }
  const committed = signer()
  const other = signer()
  await mkdir(join(root, "native/tend-shell"), { recursive: true })
  await writeFile(join(root, "native/tend-shell/tauri.conf.json"), JSON.stringify({ version: "0.0.1-alpha.90", plugins: { updater: { pubkey: committed.pubkey } } }))
  const runs: Command[] = []
  const captures: Command[] = []
  const environments: Record<string, string>[] = []
  const environment = Object.fromEntries(Object.entries({
    PATH: "/opt/homebrew/bin:/usr/bin",
    CLAUDECODE: "1",
    TEND_CHROMIUM: "/chromium",
    TAURI_SIGNING_PRIVATE_KEY: "key",
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "password",
    ...overrides.environment,
  }).filter((entry): entry is [string, string] => entry[1] !== undefined))
  const files = processLocalChannelHost(root)
  const host: LocalChannelHost = {
    ...files,
    root,
    home: join(base, "home"),
    uid: 501,
    platform: "darwin-arm64",
    environment,
    which: () => script.bun,
    capture: async (command) => {
      captures.push(command)
      const line = command.join(" ")
      if (line === `${script.bun} --version`) return `${script.bunVersion}\n`
      if (line === "git rev-parse --path-format=absolute --git-common-dir") return `${main}/.git\n`
      if (line.endsWith("tooling/build/build-id.ts digest")) return `${script.digest}\n`
      if (line.startsWith("git rev-list -1 --before=")) return `${script.receiptCommit}\n`
      if (line === `git diff --name-only ${script.receiptCommit}`) return script.changed.map(path => `${path}\n`).join("")
      if (line === "git ls-files --others --exclude-standard") return script.untracked.map(path => `${path}\n`).join("")
      throw new Error(`unexpected capture ${line}`)
    },
    probe: async () => 1,
    run: async (command, childEnvironment) => {
      runs.push(command)
      environments.push({ ...childEnvironment })
      if (command[2] === "tooling/test-shards.ts") {
        const [, , , , digest, ...rest] = command
        await mkdir(join(root, ".cache/gate-receipts"), { recursive: true })
        await writeFile(join(root, ".cache/gate-receipts", `${digest}.json`), JSON.stringify({ digest, shards: rest.filter(name => name !== "gate" && name !== "--untested"), gate: rest.includes("gate"), untested: rest.includes("--untested"), at: "2026-10-09T12:00:00.000Z" }))
      }
      if (command[3] === "build") {
        const bundle = join(root, ".cache/cargo/release/bundle/macos")
        await mkdir(bundle, { recursive: true })
        const bytes = Buffer.from("the signed app tarball")
        await writeFile(join(bundle, "Tend.app.tar.gz"), bytes)
        await writeFile(join(bundle, "Tend.app.tar.gz.sig"), (script.signedBy === "committed key" ? committed : other).signature(bytes))
        return { exitCode: 0, output: `building\nTend build metadata ${script.built}\n` }
      }
      return { exitCode: 0, output: "" }
    },
    now: () => new Date("2026-10-09T13:00:00.000Z"),
    sleep: async () => {},
    log: () => {},
  }
  const updates = join(main, ".cache/updates")
  const manifest = async (): Promise<LocalManifest> => JSON.parse(await readFile(join(updates, "latest.json"), "utf8"))
  const receipt = async (digest: string) => {
    await mkdir(join(root, ".cache/gate-receipts"), { recursive: true })
    return {
      tested: (at: string) => writeFile(join(root, ".cache/gate-receipts", `${digest}.json`), JSON.stringify({ digest, shards: ["core"], gate: true, untested: false, at })),
      untested: (at: string) => writeFile(join(root, ".cache/gate-receipts", `${digest}.json`), JSON.stringify({ digest, shards: [], gate: false, untested: true, at })),
    }
  }
  const receiptCommand = () => runs.find(command => command[2] === "tooling/test-shards.ts")?.slice(3)
  return { host, root, main, updates, runs, captures, environments, manifest, receipt, receiptCommand, committed }
}

test("a tested build publishes its signed tarball and a manifest whose notes carry the full build id", async () => {
  const world = await fixture()
  const outcome = await releaseLocal(world.host, "changed")
  expect(outcome).toEqual({ buildId: "0.0.1-alpha.90+0123456789ab", directory: world.updates })
  const tarball = "Tend-0.0.1-alpha.90-macos-arm64.app.tar.gz"
  const signature = (await readFile(join(world.updates, `${tarball}.sig`), "utf8")).trim()
  expect(await world.manifest()).toEqual({
    version: "0.0.1-alpha.90",
    notes: "0.0.1-alpha.90+0123456789ab",
    pub_date: "2026-10-09T13:00:00.000Z",
    platforms: { "darwin-aarch64": { url: `http://127.0.0.1:5198/${tarball}`, signature } },
  })
  expect(await readFile(join(world.updates, tarball), "utf8")).toBe("the signed app tarball")
  expect(world.runs.map(command => command.slice(0, 4))).toEqual([
    [BUN, "install", "--frozen-lockfile"],
    [BUN, "run", "tooling/test-shards.ts", "receipt"],
    [BUN, "run", "tooling/build/build-id.ts", "build"],
  ])
  const build = world.runs[2]!
  expect(build.slice(4, 6)).toEqual(["--bundles", "app"])
  expect(JSON.parse(build[build.indexOf("--config") + 1]!)).toEqual({
    bundle: { createUpdaterArtifacts: true },
    plugins: { updater: { endpoints: ["http://127.0.0.1:5198/latest.json"], dangerousInsecureTransportProtocol: true } },
  })
  expect(world.environments.every(environment => environment.PATH === "/opt/homebrew/bin:/opt/homebrew/bin:/usr/bin" && !("CLAUDECODE" in environment))).toBe(true)
})

test("a build whose digest differs from the receipt's publishes nothing", async () => {
  const world = await fixture({ built: "ba9876543210" })
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("The build carries ba9876543210 but the gate receipt is for 0123456789ab")
  expect(await world.host.list(world.updates)).toEqual([])
})

test("a version already published is refused before anything installs or builds", async () => {
  const world = await fixture()
  await mkdir(world.updates, { recursive: true })
  await writeFile(join(world.updates, "latest.json"), JSON.stringify({ version: "0.0.1-alpha.90", notes: "0.0.1-alpha.90+aaaaaaaaaaaa" }))
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("0.0.1-alpha.90 is already published")
  await writeFile(join(world.updates, "latest.json"), JSON.stringify({ version: "0.0.1-alpha.91", notes: "0.0.1-alpha.91+aaaaaaaaaaaa" }))
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("0.0.1-alpha.91 is already published")
  expect(world.runs).toEqual([])
})

test("--untested writes a receipt marked untested and needs no Chromium", async () => {
  const world = await fixture({ environment: { TEND_CHROMIUM: undefined } })
  await releaseLocal(world.host, "untested")
  expect(world.receiptCommand()).toEqual(["receipt", "0123456789ab", "--untested"])
  expect(JSON.parse(await readFile(join(world.root, ".cache/gate-receipts/0123456789ab.json"), "utf8")).untested).toBe(true)
})

test("by default the shards whose roots changed since the last tested receipt run, then the gate", async () => {
  const fresh = await fixture()
  await releaseLocal(fresh.host, "changed")
  expect(fresh.receiptCommand()).toEqual(["receipt", "0123456789ab", "core", "stations", "machines", "ui", "examples", "gate"])

  const world = await fixture({ changed: ["packages/kit/src/primitives.tsx", "apps/daemon/src/machines/remote-stations.ts"], untracked: ["packages/renderer/src/stations/New.tsx"] })
  await (await world.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await (await world.receipt("bbbbbbbbbbbb")).untested("2026-10-09T09:00:00.000Z")
  await releaseLocal(world.host, "changed")
  expect(world.receiptCommand()).toEqual(["receipt", "0123456789ab", "machines", "ui", "gate"])
  expect(world.captures.map(command => command.join(" "))).toContain("git rev-list -1 --before=2026-10-08T10:00:00.000Z HEAD")

  const quiet = await fixture()
  await (await quiet.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await releaseLocal(quiet.host, "changed")
  expect(quiet.receiptCommand()).toEqual(["receipt", "0123456789ab", "gate"])

  const full = await fixture()
  await (await full.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await releaseLocal(full.host, "full")
  expect(full.receiptCommand()).toEqual(["receipt", "0123456789ab", "core", "stations", "machines", "ui", "examples", "gate"])
})

test("a missing variable is named before anything runs", async () => {
  for (const name of ["TEND_CHROMIUM", "TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD"]) {
    const world = await fixture({ environment: { [name]: undefined } })
    await expect(releaseLocal(world.host, "changed")).rejects.toThrow(`release:local needs ${name} in the environment`)
    expect(world.runs).toEqual([])
  }
})

test("a bun older than 1.4.2 is refused with its path", async () => {
  const world = await fixture({ bun: "/Users/someone/.bun/bin/bun", bunVersion: "1.3.2" })
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("/Users/someone/.bun/bin/bun is bun 1.3.2, older than 1.4.2")
  expect(world.runs).toEqual([])
})

test("a tarball signed by another key is not published", async () => {
  const world = await fixture({ signedBy: "another key" })
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("does not verify against the updater key committed in tauri.conf.json")
  expect(await world.host.list(world.updates)).toEqual([])
})

test("the test mode reads --full or --untested, never both", () => {
  expect(testMode([])).toBe("changed")
  expect(testMode(["--full"])).toBe("full")
  expect(testMode(["--untested"])).toBe("untested")
  expect(() => testMode(["--full", "--untested"])).toThrow("usage")
  expect(() => testMode(["--fast"])).toThrow("usage")
})

test("the local server serves the manifest and the artifacts, never a listing, and binds loopback only", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-local-updates-"))
  scratch.push(directory)
  await writeFile(join(directory, "latest.json"), "{\"version\":\"0.0.1-alpha.90\"}")
  await mkdir(join(directory, "nested"))
  await writeFile(join(directory, ".hidden"), "secret")
  const server = serveUpdates(directory, "127.0.0.1", 0)
  try {
    const manifest = await fetch(new URL("/latest.json", server.url))
    expect(manifest.status).toBe(200)
    expect(await manifest.text()).toBe("{\"version\":\"0.0.1-alpha.90\"}")
    for (const path of ["/", "/nested", "/.hidden", "/..%2Flatest.json", "/missing.json"]) {
      expect((await fetch(new URL(path, server.url))).status).toBe(404)
    }
  } finally {
    server.stop(true)
  }
  expect(() => serveUpdates(directory, "0.0.0.0", 0)).toThrow("loopback only, not 0.0.0.0")
})

test("installing the LaunchAgent bootstraps the main checkout's server once, and a second install changes nothing", async () => {
  const world = await fixture()
  const commands: string[] = []
  let loaded = false
  const host: LocalChannelHost = {
    ...world.host,
    probe: async (command) => {
      commands.push(command.join(" "))
      return command[1] === "print" && loaded ? 0 : 1
    },
    capture: async (command, environment) => {
      if (command[0] !== "/bin/launchctl") return world.host.capture(command, environment)
      commands.push(command.join(" "))
      loaded = true
      return ""
    },
  }
  await expect(installLocalUpdates(host)).rejects.toThrow("land this change on main")
  await mkdir(join(world.main, "tooling/release"), { recursive: true })
  await writeFile(join(world.main, "tooling/release/local-channel.ts"), "")
  expect(await installLocalUpdates(host)).toBe(`Serving ${world.updates} at http://127.0.0.1:5198/latest.json`)
  const plist = join(world.host.home, "Library/LaunchAgents/dev.michiadas.tend.local-updates.plist")
  expect(await readFile(plist, "utf8")).toBe(launchAgentDocument([BUN, join(world.main, "tooling/release/local-channel.ts"), "serve", "--directory", world.updates], join(world.main, ".cache/local-updates.log")))
  expect(commands.filter(command => command.includes("bootstrap"))).toEqual([`/bin/launchctl bootstrap gui/501 ${plist}`])
  expect(await installLocalUpdates(host)).toBe(`Already serving ${world.updates} at http://127.0.0.1:5198/latest.json`)
  expect(commands.filter(command => command.includes("bootstrap"))).toHaveLength(1)
})
