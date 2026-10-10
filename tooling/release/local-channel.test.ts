import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  installLocalUpdates,
  receiptArguments,
  uninstallLocalUpdates,
  launchAgentDocument,
  processLocalChannelHost,
  releaseLocal,
  serveUpdates,
  testMode,
  type LocalChannelHost,
  type LocalManifest,
} from "./local-channel"
import type { Command } from "../build/build-id"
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
  reflog: readonly string[]
  changed: readonly string[]
  untracked: readonly string[]
  signedBy: "committed key" | "another key"
  poked: number | undefined
}

const BUN = "/opt/homebrew/bin/bun"

const fixture = async (overrides: Partial<Script> & { environment?: Record<string, string | undefined> } = {}) => {
  const base = await mkdtemp(join(tmpdir(), "tend-local-channel-"))
  scratch.push(base)
  const root = join(base, "worktree")
  const main = join(base, "main")
  const script: Script = {
    bun: BUN, bunVersion: "1.4.2", digest: "0123456789ab", built: "0123456789ab",
    reflog: ["d00d00 HEAD@{1791547200}", "c0ffee HEAD@{1791450000}"], changed: [], untracked: [], signedBy: "committed key", poked: 202, ...overrides,
  }
  const committed = signer()
  const other = signer()
  await mkdir(join(root, "native/tend-shell"), { recursive: true })
  await writeFile(join(root, "native/tend-shell/tauri.conf.json"), JSON.stringify({ version: "0.0.1-alpha.90", identifier: "dev.example.tend", plugins: { updater: { pubkey: committed.pubkey } } }))
  const runs: Command[] = []
  const pokes: string[] = []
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
      if (line === "git reflog show --date=unix --format=%H %gd HEAD") return script.reflog.map(entry => `${entry}\n`).join("")
      if (line === "git diff --name-only --no-renames c0ffee") return script.changed.map(path => `${path}\n`).join("")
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
        const shards = rest.filter(name => !["gate", "--untested", "--selected-by-changes"].includes(name))
        const receipt = rest.includes("--untested")
          ? { digest, shards: [], gate: false, untested: true, at: "2026-10-09T12:00:00.000Z" }
          : { digest, shards, gate: rest.includes("gate"), untested: false, selectedBy: rest.includes("--selected-by-changes") ? "changes" : "hand", at: "2026-10-09T12:00:00.000Z" }
        await writeFile(join(root, ".cache/gate-receipts", `${digest}.json`), JSON.stringify(receipt))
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
    poke: async (socket) => {
      pokes.push(socket)
      return script.poked
    },
  }
  const updates = join(main, ".cache/updates")
  const manifest = async (): Promise<LocalManifest> => JSON.parse(await readFile(join(updates, "latest.json"), "utf8"))
  const receipt = async (digest: string) => {
    await mkdir(join(root, ".cache/gate-receipts"), { recursive: true })
    return {
      tested: (at: string) => writeFile(join(root, ".cache/gate-receipts", `${digest}.json`), JSON.stringify({ digest, shards: ["core"], gate: true, untested: false, selectedBy: "changes", at })),
      byHand: (at: string, shards: readonly string[]) => writeFile(join(root, ".cache/gate-receipts", `${digest}.json`), JSON.stringify({ digest, shards, gate: true, untested: false, selectedBy: "hand", at })),
      beforeSelection: (at: string, shards: readonly string[]) => writeFile(join(root, ".cache/gate-receipts", `${digest}.json`), JSON.stringify({ digest, shards, gate: true, untested: false, at })),
      untested: (at: string) => writeFile(join(root, ".cache/gate-receipts", `${digest}.json`), JSON.stringify({ digest, shards: [], gate: false, untested: true, at })),
    }
  }
  const receiptCommand = () => runs.find(command => command[2] === "tooling/test-shards.ts")?.slice(3)
  return { host, root, main, updates, runs, pokes, captures, environments, manifest, receipt, receiptCommand, committed }
}

test("a tested build publishes its signed tarball and a manifest whose notes carry the full build id", async () => {
  const world = await fixture()
  const outcome = await releaseLocal(world.host, "changed")
  expect(outcome).toEqual({ buildId: "0.0.1-alpha.90+0123456789ab", directory: world.updates, check: "checking" })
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

test("a build whose digest differs from the one the tests ran on publishes nothing, even when that digest has an older receipt", async () => {
  const world = await fixture({ built: "ba9876543210" })
  await (await world.receipt("ba9876543210")).untested("2026-10-08T10:00:00.000Z")
  await expect(releaseLocal(world.host, "full")).rejects.toThrow("The build carries ba9876543210 but the tests ran on 0123456789ab")
  expect(await world.host.list(world.updates)).toEqual([])
})

test("after publishing, the running Tend is asked to check for the build at once", async () => {
  const world = await fixture()
  await releaseLocal(world.host, "changed")
  expect(world.pokes).toEqual([join(world.host.home, "Library/Application Support/dev.example.tend/update-check.sock")])
  expect((await releaseLocal((await fixture({ poked: 503 })).host, "changed")).check).toBe("already-checking")
  expect((await releaseLocal((await fixture({ poked: undefined })).host, "changed")).check).toBe("not-running")
  expect((await releaseLocal((await fixture({ poked: 404 })).host, "changed")).check).toBe("not-asked")
})

test("nothing is poked when nothing was published", async () => {
  const world = await fixture({ signedBy: "another key" })
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("does not verify")
  expect(world.pokes).toEqual([])
})

test("the poke reaches a socket that answers, and finds no Tend where none listens", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-poke-"))
  scratch.push(directory)
  const socket = join(directory, "update-check.sock")
  const requests: string[] = []
  const server = Bun.serve({ unix: socket, fetch: (request) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`)
    return new Response(null, { status: 202 })
  } })
  try {
    const host = processLocalChannelHost(directory)
    expect(await host.poke(socket)).toBe(202)
    expect(requests).toEqual(["POST /native/update-check"])
    expect(await host.poke(join(directory, "absent.sock"))).toBeUndefined()
  } finally {
    server.stop(true)
  }
})

test("a build that reports no source digest publishes nothing", async () => {
  for (const built of ["", "0123456789", "0123456789AB"]) {
    const world = await fixture({ built })
    await expect(releaseLocal(world.host, "full")).rejects.toThrow("The build did not report its source digest; nothing was published")
    expect(await world.host.list(world.updates)).toEqual([])
  }
})

test("a worktree whose node_modules is a link into another checkout is refused before bun install touches it", async () => {
  const world = await fixture()
  await mkdir(join(world.main, "node_modules"), { recursive: true })
  await symlink(join(world.main, "node_modules"), join(world.root, "node_modules"))
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow(`${join(world.root, "node_modules")} is a link into another checkout`)
  expect(world.runs).toEqual([])
})

test("a version already published is refused before anything installs or builds", async () => {
  const world = await fixture()
  await mkdir(world.updates, { recursive: true })
  await writeFile(join(world.updates, "latest.json"), JSON.stringify({ version: "0.0.1-alpha.90", notes: "0.0.1-alpha.90+aaaaaaaaaaaa" }))
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("0.0.1-alpha.90 is already published")
  await writeFile(join(world.updates, "latest.json"), JSON.stringify({ version: "0.0.1-alpha.91", notes: "0.0.1-alpha.91+aaaaaaaaaaaa" }))
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("0.0.1-alpha.91 is already published in")
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("bump the version in Cargo.toml, tauri.conf.json and wire-vocabulary.ts past 0.0.1-alpha.91")
  expect(world.runs).toEqual([])
})

test("--untested writes a receipt marked untested and needs no Chromium", async () => {
  const world = await fixture({ environment: { TEND_CHROMIUM: undefined } })
  await releaseLocal(world.host, "untested")
  expect(world.receiptCommand()).toEqual(["receipt", "0123456789ab", "--untested"])
  expect(JSON.parse(await readFile(join(world.root, ".cache/gate-receipts/0123456789ab.json"), "utf8")).untested).toBe(true)
  expect((await world.manifest()).notes).toBe("0.0.1-alpha.90+0123456789ab untested")
})

test("by default the shards whose roots changed since the last tested receipt run, then the gate", async () => {
  const fresh = await fixture()
  await releaseLocal(fresh.host, "changed")
  expect(fresh.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "core", "stations", "machines", "ui", "examples", "gate"])

  const world = await fixture({ changed: ["packages/kit/src/primitives.tsx", "apps/daemon/src/machines/remote-stations.ts"], untracked: ["packages/renderer/src/stations/New.tsx"] })
  await (await world.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await (await world.receipt("bbbbbbbbbbbb")).untested("2026-10-09T09:00:00.000Z")
  await releaseLocal(world.host, "changed")
  expect(world.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "machines", "ui", "gate"])
  expect(world.captures.map(command => command.join(" "))).toContain("git diff --name-only --no-renames c0ffee")

  const quiet = await fixture()
  await (await quiet.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await releaseLocal(quiet.host, "changed")
  expect(quiet.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "gate"])

  const forgotten = await fixture({ reflog: ["d00d00 HEAD@{1791547200}"], changed: ["packages/kit/src/primitives.tsx"] })
  await (await forgotten.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await releaseLocal(forgotten.host, "changed")
  expect(forgotten.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "core", "stations", "machines", "ui", "examples", "gate"])

  const full = await fixture()
  await (await full.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await releaseLocal(full.host, "full")
  expect(full.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "core", "stations", "machines", "ui", "examples", "gate"])
})

test("a receipt whose shards were named by hand is no baseline unless it ran every shard", async () => {
  const everyShard = ["receipt", "0123456789ab", "--selected-by-changes", "core", "stations", "machines", "ui", "examples", "gate"]
  const spot = await fixture()
  await (await spot.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await (await spot.receipt("bbbbbbbbbbbb")).byHand("2026-10-09T09:00:00.000Z", [])
  await releaseLocal(spot.host, "changed")
  expect(spot.captures.map(command => command.join(" "))).toContain("git diff --name-only --no-renames c0ffee")
  expect(spot.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "gate"])

  const alone = await fixture({ changed: ["packages/kit/src/primitives.tsx"] })
  await (await alone.receipt("bbbbbbbbbbbb")).byHand("2026-10-08T10:00:00.000Z", ["core"])
  await releaseLocal(alone.host, "changed")
  expect(alone.receiptCommand()).toEqual(everyShard)

  const older = await fixture({ changed: ["packages/kit/src/primitives.tsx"] })
  await (await older.receipt("bbbbbbbbbbbb")).beforeSelection("2026-10-08T10:00:00.000Z", ["core"])
  await releaseLocal(older.host, "changed")
  expect(older.receiptCommand()).toEqual(everyShard)

  const complete = await fixture({ changed: ["packages/kit/src/primitives.tsx"] })
  await (await complete.receipt("bbbbbbbbbbbb")).byHand("2026-10-08T10:00:00.000Z", ["core", "stations", "machines", "ui", "examples"])
  await releaseLocal(complete.host, "changed")
  expect(complete.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "ui", "gate"])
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
  await writeFile(join(directory, "latest.json.4242.partial"), "{\"version\":")
  const server = serveUpdates(directory, "127.0.0.1", 0)
  try {
    const manifest = await fetch(new URL("/latest.json", server.url))
    expect(manifest.status).toBe(200)
    expect(await manifest.text()).toBe("{\"version\":\"0.0.1-alpha.90\"}")
    for (const path of ["/", "/nested", "/.hidden", "/..%2Flatest.json", "/missing.json", "/latest.json.4242.partial"]) {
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

const git = async (cwd: string, args: readonly string[], at: string) => {
  const child = Bun.spawn(["git", ...args], {
    cwd,
    env: { PATH: process.env.PATH ?? "/usr/bin", HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`)
  return stdout.trim()
}

test("a commit dated before the last tested receipt that arrived after it still runs its shard", async () => {
  const repo = await mkdtemp(join(tmpdir(), "tend-local-channel-git-"))
  scratch.push(repo)
  await git(repo, ["init", "-q", "-b", "main"], "2026-10-08T08:00:00Z")
  await writeFile(join(repo, ".gitignore"), ".cache/\n")
  await mkdir(join(repo, "apps/daemon/src/machines"), { recursive: true })
  await writeFile(join(repo, "apps/daemon/src/machines/remote-stations.ts"), "export const a = 1\n")
  await git(repo, ["add", "."], "2026-10-08T08:00:00Z")
  await git(repo, ["commit", "-q", "-m", "A"], "2026-10-08T08:00:00Z")
  await mkdir(join(repo, "packages/kit/src"), { recursive: true })
  await writeFile(join(repo, "packages/kit/src/primitives.tsx"), "export const b = 1\n")
  await git(repo, ["add", "packages"], "2026-10-08T09:00:00Z")
  const tree = await git(repo, ["write-tree"], "2026-10-08T09:00:00Z")
  await git(repo, ["reset", "-q", "--", "packages"], "2026-10-08T09:00:00Z")
  const elsewhere = await git(repo, ["commit-tree", tree, "-p", "HEAD", "-m", "B, rebased elsewhere"], "2026-10-08T09:00:00Z")
  await git(repo, ["update-ref", "refs/heads/elsewhere", elsewhere], "2026-10-08T09:00:00Z")
  await rm(join(repo, "packages"), { recursive: true, force: true })
  await mkdir(join(repo, ".cache/gate-receipts"), { recursive: true })
  await writeFile(join(repo, ".cache/gate-receipts/aaaaaaaaaaaa.json"), JSON.stringify({ digest: "aaaaaaaaaaaa", shards: ["machines"], gate: true, untested: false, selectedBy: "changes", at: "2026-10-08T10:00:00.000Z" }))
  await git(repo, ["merge", "-q", "--ff-only", "elsewhere"], "2026-10-08T11:00:00Z")
  const host: LocalChannelHost = { ...processLocalChannelHost(repo), environment: { PATH: process.env.PATH ?? "/usr/bin", GIT_CONFIG_NOSYSTEM: "1" } }
  expect(await receiptArguments(host, "changed")).toEqual(["--selected-by-changes", "ui", "gate"])
})

test("a file moved out of a shard since the last tested receipt runs the shard it left", async () => {
  const repo = await mkdtemp(join(tmpdir(), "tend-local-channel-git-"))
  scratch.push(repo)
  await git(repo, ["init", "-q", "-b", "main"], "2026-10-08T08:00:00Z")
  await writeFile(join(repo, ".gitignore"), ".cache/\n")
  await mkdir(join(repo, "packages/kit/src"), { recursive: true })
  await writeFile(join(repo, "packages/kit/src/moved.ts"), "export const moved = 1\n".repeat(20))
  await git(repo, ["add", "."], "2026-10-08T08:00:00Z")
  await git(repo, ["commit", "-q", "-m", "A"], "2026-10-08T08:00:00Z")
  await mkdir(join(repo, ".cache/gate-receipts"), { recursive: true })
  await writeFile(join(repo, ".cache/gate-receipts/aaaaaaaaaaaa.json"), JSON.stringify({ digest: "aaaaaaaaaaaa", shards: ["ui"], gate: true, untested: false, selectedBy: "changes", at: "2026-10-08T10:00:00.000Z" }))
  await mkdir(join(repo, "apps/daemon/src"), { recursive: true })
  await git(repo, ["mv", "packages/kit/src/moved.ts", "apps/daemon/src/moved.ts"], "2026-10-08T11:00:00Z")
  await git(repo, ["commit", "-q", "-m", "move"], "2026-10-08T11:00:00Z")
  const host: LocalChannelHost = { ...processLocalChannelHost(repo), environment: { PATH: process.env.PATH ?? "/usr/bin", GIT_CONFIG_NOSYSTEM: "1" } }
  expect(await receiptArguments(host, "changed")).toEqual(["--selected-by-changes", "core", "ui", "gate"])
})

test("uninstalling boots the agent out, waits until launchd lets it go, and removes the plist", async () => {
  const world = await fixture()
  const commands: string[] = []
  let printsLeft = 3
  const host: LocalChannelHost = {
    ...world.host,
    probe: async (command) => {
      commands.push(command.slice(1).join(" "))
      if (command[1] !== "print") return 0
      printsLeft -= 1
      return printsLeft >= 0 ? 0 : 113
    },
  }
  const plist = join(world.host.home, "Library/LaunchAgents/dev.michiadas.tend.local-updates.plist")
  await mkdir(join(world.host.home, "Library/LaunchAgents"), { recursive: true })
  await writeFile(plist, "<plist/>")
  expect(await uninstallLocalUpdates(host)).toBe(`Stopped serving local updates; removed ${plist}`)
  expect(commands).toEqual([
    "print gui/501/dev.michiadas.tend.local-updates",
    "bootout gui/501/dev.michiadas.tend.local-updates",
    "print gui/501/dev.michiadas.tend.local-updates",
    "print gui/501/dev.michiadas.tend.local-updates",
    "print gui/501/dev.michiadas.tend.local-updates",
  ])
  expect(await world.host.readText(plist)).toBeUndefined()
  expect(await uninstallLocalUpdates({ ...world.host, probe: async () => 113 })).toBe(`Stopped serving local updates; removed ${plist}`)
})
