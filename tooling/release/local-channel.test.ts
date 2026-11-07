import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  bumpVersion,
  installLocal,
  installLocalUpdates,
  playwrightChromium,
  publishInstall,
  pushMain,
  releaseVersion,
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
  changedLater: readonly string[]
  untracked: readonly string[]
  signedBy: "committed key" | "another key"
  poked: number | undefined
  fromMain: boolean
  branch: string
  status: string
  behind: number
  subject: string
  pushed: "accepted" | "refused" | "behind" | "conflicting"
}

const BUN = "/opt/homebrew/bin/bun"

const fixture = async (overrides: Partial<Script> & { environment?: Record<string, string | undefined> } = {}) => {
  const base = await mkdtemp(join(tmpdir(), "tend-local-channel-"))
  scratch.push(base)
  const root = join(base, "worktree")
  const main = join(base, "main")
  const script: Script = {
    bun: BUN, bunVersion: "1.4.2", digest: "0123456789ab", built: "0123456789ab",
    reflog: ["d00d00 HEAD@{1791547200}", "c0ffee HEAD@{1791450000}"], changed: [], changedLater: [], untracked: [], signedBy: "committed key", poked: 202,
    fromMain: false, branch: "main", status: "", behind: 0, subject: "fix(sessions): something", pushed: "accepted", ...overrides,
  }
  const committed = signer()
  const other = signer()
  await mkdir(join(root, "native/tend-shell"), { recursive: true })
  await writeFile(join(root, "native/tend-shell/tauri.conf.json"), JSON.stringify({ version: "0.0.1-alpha.190", identifier: "dev.example.tend", plugins: { updater: { pubkey: committed.pubkey } } }))
  const runs: Command[] = []
  const pokes: string[] = []
  const captures: Command[] = []
  const environments: Record<string, string>[] = []
  const detached: { command: Command; environment: Record<string, string>; log: string }[] = []
  const lines: string[] = []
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
      if (line === "git rev-parse --path-format=absolute --git-common-dir") return `${script.fromMain ? root : main}/.git\n`
      if (line === "git rev-parse --abbrev-ref HEAD") return `${script.branch}\n`
      if (line === "git status --porcelain --untracked-files=no") return script.status
      if (line === "git fetch --quiet origin") return ""
      if (line === "git rev-list --count HEAD..origin/main") return `${script.behind}\n`
      if (line === "git log -1 --format=%s") return `${script.subject}\n`
      if (line.startsWith("git commit --quiet -m ")) return ""
      if (line === "git push --quiet origin main" && script.pushed === "refused") throw new Error("git push --quiet origin main exited with 1: rejected")
      if (line === "git push --quiet origin main" && script.pushed !== "accepted" && !captures.some(earlier => earlier.join(" ") === "git rebase --quiet origin/main")) {
        throw new Error("git push --quiet origin main exited with 1: To origin\n ! [rejected]        main -> main (fetch first)")
      }
      if (line === "git push --quiet origin main") return ""
      if (line === "git rebase --quiet origin/main" && script.pushed === "conflicting") throw new Error("git rebase --quiet origin/main exited with 1: CONFLICT")
      if (line === "git rebase --quiet origin/main") return ""
      if (line === "git diff --name-only --diff-filter=U") return "native/tend-shell/tauri.conf.json\n"
      if (line === "git rebase --abort") return ""
      if (line.startsWith("git tag v")) return ""
      if (line === "git rev-parse HEAD") return `${BUILT_HEAD}\n`
      if (line.startsWith("git -c trailer.ifExists=replace commit --amend ")) return ""
      if (line === `git log --format=%s ${BUILT_HEAD}..HEAD~1`) return "fix(stations): R-492\nfeat(kit): later\n"
      if (line.startsWith("git push --quiet origin refs/tags/v")) return ""
      if (command[0] === "/bin/launchctl") return ""
      if (line.endsWith("tooling/build/build-id.ts digest")) return `${script.digest}\n`
      if (line === "git reflog show --date=unix --format=%H %gd HEAD") return script.reflog.map(entry => `${entry}\n`).join("")
      if (line === "git diff --name-only --no-renames c0ffee") return script.changed.map(path => `${path}\n`).join("")
      if (line === "git diff --name-only --no-renames d00d00") return script.changedLater.map(path => `${path}\n`).join("")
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
    log: (line) => { lines.push(line) },
    poke: async (socket) => {
      pokes.push(socket)
      return script.poked
    },
    startDetached: async (command, environment, log) => {
      detached.push({ command, environment: { ...environment }, log })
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
  const passes = async (at: string, shards: readonly string[]) => {
    await mkdir(join(root, ".cache/gate-passes"), { recursive: true })
    await writeFile(join(root, ".cache/gate-passes", `ffffffffffff-${Date.parse(at)}.json`), JSON.stringify({ digest: "ffffffffffff", at, shards }))
  }
  const receiptCommand = () => runs.find(command => command[2] === "tooling/test-shards.ts")?.slice(3)
  return { host, root, main, base, updates, runs, pokes, captures, environments, detached, lines, manifest, receipt, passes, receiptCommand, committed }
}

test("a tested build publishes its signed tarball and a manifest whose notes carry the full build id", async () => {
  const world = await fixture()
  const outcome = await releaseLocal(world.host, "changed")
  expect(outcome).toEqual({ buildId: "0.0.1-alpha.190+0123456789ab", directory: world.updates, check: "checking" })
  const tarball = "Tend-0.0.1-alpha.190-macos-arm64.app.tar.gz"
  const signature = (await readFile(join(world.updates, `${tarball}.sig`), "utf8")).trim()
  expect(await world.manifest()).toEqual({
    version: "0.0.1-alpha.190",
    notes: "0.0.1-alpha.190+0123456789ab",
    pub_date: "2026-10-09T13:00:00.000Z",
    commit: BUILT_HEAD,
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
  await writeFile(join(world.updates, "latest.json"), JSON.stringify({ version: "0.0.1-alpha.190", notes: "0.0.1-alpha.190+aaaaaaaaaaaa" }))
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("0.0.1-alpha.190 is already published")
  await writeFile(join(world.updates, "latest.json"), JSON.stringify({ version: "0.0.1-alpha.191", notes: "0.0.1-alpha.191+aaaaaaaaaaaa" }))
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("0.0.1-alpha.191 is already published in")
  await expect(releaseLocal(world.host, "changed")).rejects.toThrow("bun run install:local bumps past it")
  expect(world.runs).toEqual([])
})

test("--untested writes a receipt marked untested and needs no Chromium", async () => {
  const world = await fixture({ environment: { TEND_CHROMIUM: undefined } })
  await releaseLocal(world.host, "untested")
  expect(world.receiptCommand()).toEqual(["receipt", "0123456789ab", "--untested"])
  expect(JSON.parse(await readFile(join(world.root, ".cache/gate-receipts/0123456789ab.json"), "utf8")).untested).toBe(true)
  expect((await world.manifest()).notes).toBe("0.0.1-alpha.190+0123456789ab untested")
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

test("a retry skips the shards that passed in a failed run when no commit since then touches their roots", async () => {
  const world = await fixture({
    changed: ["packages/kit/src/primitives.tsx", "apps/daemon/src/state/state-document.ts", "examples/stations/brian/prs/station.ts"],
    changedLater: ["examples/stations/brian/prs/station.ts"],
  })
  await (await world.receipt("aaaaaaaaaaaa")).tested("2026-10-08T10:00:00.000Z")
  await world.passes("2026-10-09T12:30:00.000Z", ["ui", "examples"])
  await releaseLocal(world.host, "changed")
  expect(world.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "core", "examples", "gate"])
  expect(world.lines).toContain("Reusing ui: it passed in a failed run since the last receipt, and no commit since then touches its roots")

  const stale = await fixture({ changedLater: ["packages/kit/src/primitives.tsx"] })
  await (await stale.receipt("aaaaaaaaaaaa")).tested("2026-10-09T13:00:00.000Z")
  await stale.passes("2026-10-08T09:30:00.000Z", ["ui"])
  await releaseLocal(stale.host, "changed")
  expect(stale.receiptCommand()).toEqual(["receipt", "0123456789ab", "--selected-by-changes", "ui", "gate"])

  const full = await fixture({ changed: ["packages/kit/src/primitives.tsx"] })
  await full.passes("2026-10-09T12:30:00.000Z", ["ui"])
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
    await expect(releaseLocal(world.host, "changed")).rejects.toThrow(`The release step needs ${name} in the environment`)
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
  await writeFile(join(directory, "latest.json"), "{\"version\":\"0.0.1-alpha.190\"}")
  await mkdir(join(directory, "nested"))
  await writeFile(join(directory, ".hidden"), "secret")
  await writeFile(join(directory, "latest.json.4242.partial"), "{\"version\":")
  const server = serveUpdates(directory, "127.0.0.1", 0)
  try {
    const manifest = await fetch(new URL("/latest.json", server.url))
    expect(manifest.status).toBe(200)
    expect(await manifest.text()).toBe("{\"version\":\"0.0.1-alpha.190\"}")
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

const FLOOR = "0.0.1-alpha.150"
const KEY = "untrusted comment: rsign encrypted secret key\nRWRTY0Iy-KEY-BODY-7f3a\n"
const PASSWORD = "PASSWORD-91c2"
const PIN_PATHS = ["native/tend-shell/tauri.conf.json", "native/tend-shell/Cargo.toml", "native/tend-shell/Cargo.lock", "packages/protocol/src/wire-vocabulary.ts"]

const pins = (version: string, pubkey: string): Record<string, string> => ({
  "native/tend-shell/tauri.conf.json": `{\n  "productName": "Tend",\n  "version": "${version}",\n  "identifier": "dev.example.tend",\n  "plugins": {\n    "updater": { "pubkey": "${pubkey}" },\n    "version": "untouched"\n  }\n}\n`,
  "native/tend-shell/Cargo.toml": `[package]\nname = "tend-native"\nversion = "${version}"\n\n[dependencies]\nserde = { version = "1" }\n`,
  "native/tend-shell/Cargo.lock": `[[package]]\nname = "serde"\nversion = "1.0.0"\n\n[[package]]\nname = "tend-native"\nversion = "${version}"\ndependencies = [\n "serde",\n]\n`,
  "packages/protocol/src/wire-vocabulary.ts": `export const WIRE_PROTOCOL_VERSION = 1\n\nexport const TEND_BUILD_VERSION = "${version}"\n\nexport const TEND_CUTOVER_FLOOR = "${FLOOR}"\n`,
})

const writeFiles = async (root: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true })
    await writeFile(join(root, path), text)
  }
}

const installWorld = async (overrides: Partial<Script> & { environment?: Record<string, string | undefined>; version?: string; published?: string } = {}) => {
  const world = await fixture({
    fromMain: true,
    ...overrides,
    environment: { TEND_CHROMIUM: undefined, TAURI_SIGNING_PRIVATE_KEY: undefined, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: undefined, ...overrides.environment },
  })
  const home = world.host.home
  const caches = join(home, "Library/Caches/ms-playwright")
  await writeFiles(world.root, { ...pins(overrides.version ?? "0.0.1-alpha.190", world.committed.pubkey), "tooling/release/local-channel.ts": "" })
  await writeFiles(home, { ".tauri/tend.key": KEY, ".tauri/tend.key.password": `${PASSWORD}\n` })
  await writeFiles(caches, {
    "chromium-1134/chrome-mac/Chromium.app/Contents/MacOS/Chromium": "",
    "chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing": "",
    "chromium-1300/chrome-mac-arm64/ABOUT": "",
    "chromium_headless_shell-1400/chrome-mac-arm64/chrome-headless-shell": "",
  })
  if (overrides.published !== undefined) await writeFiles(world.root, { ".cache/updates/latest.json": JSON.stringify({ version: overrides.published }) })
  const pinned = async () => Object.fromEntries(await Promise.all(PIN_PATHS.map(async path => [path, await readFile(join(world.root, path), "utf8")])))
  const commits = () => world.captures.filter(command => command[1] === "commit")
  return { ...world, caches, pinned, commits }
}

const pinsAt = (version: string, pubkey: string) => Object.fromEntries(PIN_PATHS.map(path => [path, pins(version, pubkey)[path]]))

test("the next version is one past the newer of the committed and the published version", () => {
  expect(releaseVersion("0.0.1-alpha.195", "0.0.1-alpha.190", "fix: x")).toEqual({ version: "0.0.1-alpha.196", bump: true })
  expect(releaseVersion("0.0.1-alpha.190", "0.0.1-alpha.193", "fix: x")).toEqual({ version: "0.0.1-alpha.194", bump: true })
  expect(releaseVersion("0.0.1-alpha.190", "0.0.1-alpha.190", "fix: x")).toEqual({ version: "0.0.1-alpha.191", bump: true })
  expect(releaseVersion("0.0.1-alpha.190", null, "fix: x")).toEqual({ version: "0.0.1-alpha.191", bump: true })
  expect(releaseVersion("0.0.1-alpha.191", "0.0.1-alpha.190", "chore(release): 0.0.1-alpha.191")).toEqual({ version: "0.0.1-alpha.191", bump: false })
  expect(releaseVersion("0.0.1-alpha.191", null, "chore(release): 0.0.1-alpha.191")).toEqual({ version: "0.0.1-alpha.191", bump: false })
  expect(releaseVersion("0.0.1-alpha.191", "0.0.1-alpha.191", "chore(release): 0.0.1-alpha.191")).toEqual({ version: "0.0.1-alpha.192", bump: true })
  expect(() => releaseVersion("1.2.0", null, "fix: x")).toThrow("native/tend-shell/tauri.conf.json holds version 1.2.0, not 0.0.1-alpha.N")
})

test("install:local bumps the four pins, commits them, and starts the publish in the background with the key, the password and the newest Chromium", async () => {
  const world = await installWorld({ published: "0.0.1-alpha.188" })
  const outcome = await installLocal(world.host, "changed")
  expect(outcome).toEqual({ version: "0.0.1-alpha.191", log: join(world.root, ".cache/install/0.0.1-alpha.191.log") })
  expect(await world.pinned()).toEqual(pinsAt("0.0.1-alpha.191", world.committed.pubkey))
  expect(world.commits()).toEqual([["git", "commit", "--quiet", "-m", "chore(release): 0.0.1-alpha.191", "--", ...PIN_PATHS]])
  expect(world.captures.map(command => command.join(" "))).toContain("git fetch --quiet origin")
  expect(world.runs).toEqual([])
  expect(world.detached).toHaveLength(1)
  const [child] = world.detached
  expect(child!.command).toEqual([BUN, join(world.root, "tooling/release/local-channel.ts"), "publish", "0.0.1-alpha.191"])
  expect(child!.log).toBe(outcome.log)
  expect(child!.environment.TAURI_SIGNING_PRIVATE_KEY).toBe(KEY)
  expect(child!.environment.TAURI_SIGNING_PRIVATE_KEY_PASSWORD).toBe(PASSWORD)
  expect(child!.environment.TEND_CHROMIUM).toBe(join(world.caches, "chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"))
})

test("a rerun after a failed publish reuses the unpublished bump commit instead of bumping again", async () => {
  const world = await installWorld({ version: "0.0.1-alpha.191", published: "0.0.1-alpha.190", subject: "chore(release): 0.0.1-alpha.191" })
  expect((await installLocal(world.host, "changed")).version).toBe("0.0.1-alpha.191")
  expect(world.commits()).toEqual([])
  expect(await world.pinned()).toEqual(pinsAt("0.0.1-alpha.191", world.committed.pubkey))
  expect(world.detached.map(child => child.command[3])).toEqual(["0.0.1-alpha.191"])
})

test("a rerun that reuses an unpublished bump commit still refuses a cutover floor above its release and starts nothing", async () => {
  const world = await installWorld({ version: "0.0.1-alpha.191", published: "0.0.1-alpha.190", subject: "chore(release): 0.0.1-alpha.191" })
  const vocabulary = join(world.root, "packages/protocol/src/wire-vocabulary.ts")
  await writeFile(vocabulary, (await readFile(vocabulary, "utf8")).replace(FLOOR, "0.0.1-alpha.300"))
  await expect(installLocal(world.host, "changed")).rejects.toThrow("TEND_CUTOVER_FLOOR is 0.0.1-alpha.300, above the release 0.0.1-alpha.191 itself")
  expect(world.commits()).toEqual([])
  expect(world.detached).toEqual([])
})

test("a bump commit that was already published is bumped past", async () => {
  const world = await installWorld({ version: "0.0.1-alpha.191", published: "0.0.1-alpha.191", subject: "chore(release): 0.0.1-alpha.191" })
  expect((await installLocal(world.host, "changed")).version).toBe("0.0.1-alpha.192")
  expect(world.commits()).toHaveLength(1)
})

test("install:local refuses, before bumping or starting anything, off main, with tracked changes, behind origin, or outside the main checkout", async () => {
  const cases: [Partial<Script>, string][] = [
    [{ fromMain: false }, "install:local runs from the main checkout"],
    [{ branch: "brian/feature" }, "is on brian/feature"],
    [{ branch: "HEAD" }, "is on HEAD"],
    [{ status: " M apps/daemon/src/index.ts\n" }, "has uncommitted changes to tracked files"],
    [{ behind: 2 }, "main is 2 commits behind origin/main; pull first"],
  ]
  for (const [overrides, refusal] of cases) {
    const world = await installWorld(overrides)
    await expect(installLocal(world.host, "changed")).rejects.toThrow(refusal)
    expect(world.commits()).toEqual([])
    expect(world.detached).toEqual([])
    expect(await world.pinned()).toEqual(pinsAt("0.0.1-alpha.190", world.committed.pubkey))
  }
  const untracked = await installWorld({ untracked: ["notes.md"] })
  expect((await installLocal(untracked.host, "changed")).version).toBe("0.0.1-alpha.191")
  await expect(installLocal({ ...(await installWorld()).host, platform: "linux-x64" }, "changed")).rejects.toThrow("darwin-aarch64 only, and this is linux-x64")
})

test("a missing key or password file is named, and nothing is bumped", async () => {
  for (const file of [".tauri/tend.key", ".tauri/tend.key.password"]) {
    const world = await installWorld()
    await rm(join(world.host.home, file))
    await expect(installLocal(world.host, "changed")).rejects.toThrow(`${join(world.host.home, file)} is missing`)
    expect(world.commits()).toEqual([])
    expect(world.detached).toEqual([])
  }
})

test("signing variables already in the environment are used only when both are set", async () => {
  const both = await installWorld({ environment: { TAURI_SIGNING_PRIVATE_KEY: "env key", TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "env password" } })
  await rm(join(both.host.home, ".tauri"), { recursive: true })
  await installLocal(both.host, "changed")
  expect(both.detached[0]!.environment.TAURI_SIGNING_PRIVATE_KEY).toBe("env key")
  expect(both.detached[0]!.environment.TAURI_SIGNING_PRIVATE_KEY_PASSWORD).toBe("env password")

  const one = await installWorld({ environment: { TAURI_SIGNING_PRIVATE_KEY: "env key" } })
  await installLocal(one.host, "changed")
  expect(one.detached[0]!.environment.TAURI_SIGNING_PRIVATE_KEY).toBe(KEY)
  expect(one.detached[0]!.environment.TAURI_SIGNING_PRIVATE_KEY_PASSWORD).toBe(PASSWORD)
})

test("Chromium comes from TEND_CHROMIUM, else the newest Playwright Chromium that has an executable, else install:local refuses unless untested", async () => {
  const given = await installWorld({ environment: { TEND_CHROMIUM: "/Applications/Chromium.app/Contents/MacOS/Chromium" } })
  await installLocal(given.host, "changed")
  expect(given.detached[0]!.environment.TEND_CHROMIUM).toBe("/Applications/Chromium.app/Contents/MacOS/Chromium")

  const world = await installWorld()
  expect(await playwrightChromium(world.host)).toBe(join(world.caches, "chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"))
  await rm(join(world.caches, "chromium-1234"), { recursive: true })
  expect(await playwrightChromium(world.host)).toBe(join(world.caches, "chromium-1134/chrome-mac/Chromium.app/Contents/MacOS/Chromium"))

  const none = await installWorld()
  await rm(none.caches, { recursive: true })
  await expect(installLocal(none.host, "changed")).rejects.toThrow("No Chromium for the tests: set TEND_CHROMIUM")
  expect(none.commits()).toEqual([])
  const untested = await installLocal(none.host, "untested")
  expect(none.detached[0]!.command.slice(3)).toEqual([untested.version, "--untested"])
  expect("TEND_CHROMIUM" in none.detached[0]!.environment).toBe(false)
})

const childOf = async (world: Awaited<ReturnType<typeof installWorld>>) => {
  await installLocal(world.host, "changed")
  const [child] = world.detached
  const notices: string[] = []
  const host: LocalChannelHost = {
    ...world.host,
    environment: child!.environment,
    probe: async (command) => {
      if (command[0] === "/usr/bin/osascript") notices.push(command.join(" "))
      return 1
    },
  }
  return { host, version: child!.command[3]!, notices }
}

test("the background publish signs with the key, publishes, pushes the bump, and its last line and notification say so", async () => {
  const world = await installWorld()
  const child = await childOf(world)
  expect(await publishInstall(child.host, child.version, "changed")).toBe(true)
  expect(world.environments.length).toBeGreaterThan(0)
  expect(world.environments.every(environment => environment.TAURI_SIGNING_PRIVATE_KEY === KEY && environment.TAURI_SIGNING_PRIVATE_KEY_PASSWORD === PASSWORD)).toBe(true)
  expect(JSON.parse(await readFile(join(world.root, ".cache/updates/latest.json"), "utf8")).version).toBe("0.0.1-alpha.191")
  expect(world.captures.map(command => command.join(" "))).toContain("git push --quiet origin main")
  expect(world.captures.map(command => command.join(" "))).toEqual(expect.arrayContaining(["git tag v0.0.1-alpha.191", "git push --quiet origin refs/tags/v0.0.1-alpha.191"]))
  expect(world.lines.at(-1)).toBe("Published 0.0.1-alpha.191+0123456789ab and pushed chore(release): 0.0.1-alpha.191 to origin/main. Tend is checking for it now.")
  expect(child.notices).toHaveLength(1)
  expect(child.notices[0]).toContain("Published 0.0.1-alpha.191+0123456789ab")
})

test("a failed background publish keeps the bump commit local, pushes nothing, and says so", async () => {
  const world = await installWorld({ signedBy: "another key" })
  const child = await childOf(world)
  expect(await publishInstall(child.host, child.version, "changed")).toBe(false)
  expect(world.captures.map(command => command.join(" "))).not.toContain("git push --quiet origin main")
  expect(world.captures.map(command => command.join(" ")).some(line => line.startsWith("git tag "))).toBe(false)
  expect(world.lines.at(-1)).toStartWith("0.0.1-alpha.191 was not published: ")
  expect(world.lines.at(-1)).toEndWith("The commit chore(release): 0.0.1-alpha.191 stays local; bun run install:local tries it again.")
})

test("a refused push after a publish says the build is out and the commit needs pushing", async () => {
  const world = await installWorld({ pushed: "refused" })
  const child = await childOf(world)
  expect(await publishInstall(child.host, child.version, "changed")).toBe(true)
  expect(world.lines.at(-1)).toContain("Pushing chore(release): 0.0.1-alpha.191 to origin/main failed, so push it by hand")
  expect(world.lines.at(-1)).toContain("the build is tag v0.0.1-alpha.191")
  expect(world.captures.map(command => command.join(" "))).toContain("git push --quiet origin refs/tags/v0.0.1-alpha.191")
})

test("a push refused because origin/main moved during the install rebases the release commit and names the commits the build does not carry", async () => {
  const world = await installWorld({ pushed: "behind" })
  const child = await childOf(world)
  expect(await publishInstall(child.host, child.version, "changed")).toBe(true)
  expect(world.lines.at(-1)).toBe("Published 0.0.1-alpha.191+0123456789ab and pushed chore(release): 0.0.1-alpha.191 to origin/main. Tend is checking for it now. Built from b0117c0ffee1; 2 commits that landed meanwhile are not in this build: fix(stations): R-492; feat(kit): later.")
  expect(world.captures.map(command => command.join(" "))).toContain(`git -c trailer.ifExists=replace commit --amend --quiet --no-edit --trailer Built-From: ${BUILT_HEAD}`)
})

test("a release commit that conflicts with origin/main stays local and the line names the files", async () => {
  const world = await installWorld({ pushed: "conflicting" })
  const child = await childOf(world)
  expect(await publishInstall(child.host, child.version, "changed")).toBe(true)
  expect(world.captures.map(command => command.join(" "))).toContain("git rebase --abort")
  expect(world.lines.at(-1)).toBe("Published 0.0.1-alpha.191+0123456789ab. Tend is checking for it now. chore(release): 0.0.1-alpha.191 conflicts with origin/main in native/tend-shell/tauri.conf.json, so it stays local, as it was; the build is tag v0.0.1-alpha.191.")
})

test("the key and the password never reach a log line, a notification, a command or an error", async () => {
  const outcomes: string[] = []
  for (const overrides of [{}, { signedBy: "another key" as const }, { pushed: "refused" as const }, { built: "ba9876543210" }]) {
    const world = await installWorld(overrides)
    const child = await childOf(world)
    await publishInstall(child.host, child.version, "changed")
    outcomes.push(...world.lines, ...child.notices, ...world.captures.map(command => command.join(" ")), ...world.runs.map(command => command.join(" ")), ...world.detached.map(started => [...started.command, started.log].join(" ")))
  }
  for (const overrides of [{ behind: 1 }, { status: " M x\n" }]) {
    const world = await installWorld(overrides)
    outcomes.push(await installLocal(world.host, "changed").then(() => "", (error: Error) => error.message))
  }
  expect(outcomes.length).toBeGreaterThan(10)
  expect(outcomes.filter(text => text.includes("KEY-BODY") || text.includes(PASSWORD))).toEqual([])
})

test("a bump refuses a cutover floor above the version it bumps to, and changes nothing", async () => {
  const repo = await mkdtemp(join(tmpdir(), "tend-local-channel-floor-"))
  scratch.push(repo)
  await git(repo, ["init", "-q", "-b", "main"], "2026-10-08T08:00:00Z")
  const raised = { ...pins("0.0.1-alpha.190", "pubkey") }
  raised["packages/protocol/src/wire-vocabulary.ts"] = raised["packages/protocol/src/wire-vocabulary.ts"]!.replace(FLOOR, "0.0.1-alpha.192")
  await writeFiles(repo, raised)
  await git(repo, ["add", "."], "2026-10-08T08:00:00Z")
  await git(repo, ["commit", "-q", "-m", "A"], "2026-10-08T08:00:00Z")
  const identity = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", HOME: repo, GIT_CONFIG_NOSYSTEM: "1" }
  await expect(bumpVersion({ ...processLocalChannelHost(repo), environment: { PATH: process.env.PATH ?? "/usr/bin", ...identity } }, "0.0.1-alpha.191"))
    .rejects.toThrow("TEND_CUTOVER_FLOOR is 0.0.1-alpha.192, above the release 0.0.1-alpha.191 itself; lower it to a version this release reaches; nothing was changed")
  expect(await git(repo, ["log", "-1", "--format=%s"], "2026-10-08T09:00:00Z")).toBe("A")
  expect(await git(repo, ["status", "--porcelain"], "2026-10-08T09:00:00Z")).toBe("")
})

test("the bump commit holds exactly the four version pins, even beside untracked files", async () => {
  const repo = await mkdtemp(join(tmpdir(), "tend-local-channel-bump-"))
  scratch.push(repo)
  await git(repo, ["init", "-q", "-b", "main"], "2026-10-08T08:00:00Z")
  await writeFiles(repo, { ...pins("0.0.1-alpha.190", "pubkey"), "README.md": "tend\n" })
  await git(repo, ["add", "."], "2026-10-08T08:00:00Z")
  await git(repo, ["commit", "-q", "-m", "A"], "2026-10-08T08:00:00Z")
  await writeFiles(repo, { "scratch.md": "untracked\n" })
  const identity = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", HOME: repo, GIT_CONFIG_NOSYSTEM: "1" }
  await bumpVersion({ ...processLocalChannelHost(repo), environment: { PATH: process.env.PATH ?? "/usr/bin", ...identity } }, "0.0.1-alpha.191")
  expect(await git(repo, ["log", "-1", "--format=%s"], "2026-10-08T09:00:00Z")).toBe("chore(release): 0.0.1-alpha.191")
  expect((await git(repo, ["show", "--name-only", "--format=", "HEAD"], "2026-10-08T09:00:00Z")).split("\n").sort()).toEqual([...PIN_PATHS].sort())
  expect(await git(repo, ["status", "--porcelain"], "2026-10-08T09:00:00Z")).toBe("?? scratch.md")
  expect(await git(repo, ["show", "HEAD:native/tend-shell/Cargo.lock"], "2026-10-08T09:00:00Z")).toBe(pins("0.0.1-alpha.191", "pubkey")["native/tend-shell/Cargo.lock"]!.trim())
})

const BUILT_HEAD = "b0117c0ffee1b0117c0ffee1b0117c0ffee1b011"

const IDENTITY = { GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" }

const releaseRace = async () => {
  const base = await mkdtemp(join(tmpdir(), "tend-local-channel-race-"))
  scratch.push(base)
  const origin = join(base, "origin.git")
  const local = join(base, "local")
  const other = join(base, "other")
  const at = "2026-10-28T12:00:00Z"
  await mkdir(origin)
  await git(origin, ["init", "-q", "--bare", "-b", "main"], at)
  await git(base, ["clone", "-q", origin, local], at)
  await writeFiles(local, { ...pins("0.0.1-alpha.190", "pubkey"), "README.md": "tend\n" })
  await git(local, ["add", "."], at)
  await git(local, ["commit", "-q", "-m", "A"], at)
  await git(local, ["push", "-q", "origin", "main"], at)
  await git(base, ["clone", "-q", origin, other], at)
  await writeFiles(local, pins("0.0.1-alpha.191", "pubkey"))
  await git(local, ["commit", "-q", "-am", "chore(release): 0.0.1-alpha.191"], at)
  await git(local, ["tag", "v0.0.1-alpha.191"], at)
  const built = await git(local, ["rev-parse", "HEAD"], at)
  let landed = 0
  const land = async (files: Record<string, string>) => {
    landed += 1
    await writeFiles(other, files)
    await git(other, ["commit", "-q", "-am", `R-${landed}`], at)
    await git(other, ["push", "-q", "origin", "main"], at)
  }
  const captures: Command[] = []
  const landsBeforePush: Record<string, string>[] = []
  const files = processLocalChannelHost(local)
  const host: LocalChannelHost = {
    ...files,
    environment: { PATH: process.env.PATH ?? "/usr/bin", HOME: base, ...IDENTITY },
    capture: async (command, environment) => {
      captures.push(command)
      if (command.join(" ") === "git push --quiet origin main") {
        const files = landsBeforePush.shift()
        if (files !== undefined) await land(files)
      }
      return files.capture(command, environment)
    },
  }
  const head = (cwd: string, ref: string) => git(cwd, ["rev-parse", ref], at)
  return { host, local, other, origin, built, captures, landsBeforePush, head, at }
}

test("a release commit refused because a builder landed is rebased onto the builder's commit and pushed", async () => {
  const race = await releaseRace()
  race.landsBeforePush.push({ "README.md": "tend, after R-1\n" })
  expect(await pushMain(race.host)).toEqual({ pushed: true, built: race.built, missed: ["R-1"] })
  const remote = await race.head(race.origin, "main")
  expect(remote).toBe(await race.head(race.local, "HEAD"))
  expect(await git(race.origin, ["log", "-3", "--format=%s", "main"], race.at)).toBe("chore(release): 0.0.1-alpha.191\nR-1\nA")
  expect(await race.head(race.local, "v0.0.1-alpha.191")).toBe(race.built)
  expect(await git(race.local, ["show", "main:native/tend-shell/tauri.conf.json"], race.at)).toContain('"version": "0.0.1-alpha.191"')
})

test("a rebased release commit names the commit the build was made from, once, and the tag stays on the built commit", async () => {
  const race = await releaseRace()
  race.landsBeforePush.push({ "README.md": "R-1\n" }, { "README.md": "R-2\n" })
  await pushMain(race.host)
  expect(await git(race.origin, ["log", "-1", "--format=%(trailers:key=Built-From,valueonly)", "main"], race.at)).toBe(race.built)
  expect(await race.head(race.local, "v0.0.1-alpha.191")).toBe(race.built)
})

test("a release commit pushed without a rebase carries no Built-From and misses nothing", async () => {
  const race = await releaseRace()
  expect(await pushMain(race.host)).toEqual({ pushed: true, built: race.built, missed: [] })
  expect(await race.head(race.origin, "main")).toBe(race.built)
  expect(await git(race.origin, ["log", "-1", "--format=%B", "main"], race.at)).toBe("chore(release): 0.0.1-alpha.191")
})

test("origin/main moving again between attempts still lands the release within five pushes", async () => {
  const race = await releaseRace()
  race.landsBeforePush.push({ "README.md": "R-1\n" }, { "README.md": "R-2\n" }, { "README.md": "R-3\n" })
  expect(await pushMain(race.host)).toEqual({ pushed: true, built: race.built, missed: ["R-3", "R-2", "R-1"] })
  expect(await git(race.origin, ["log", "-5", "--format=%s", "main"], race.at)).toBe("chore(release): 0.0.1-alpha.191\nR-3\nR-2\nR-1\nA")
  expect(race.captures.filter(command => command.join(" ") === "git push --quiet origin main")).toHaveLength(4)
})

test("origin/main moving on every attempt gives up after five pushes with the push's own error", async () => {
  const race = await releaseRace()
  race.landsBeforePush.push(...[1, 2, 3, 4, 5].map(n => ({ "README.md": `R-${n}\n` })))
  await expect(pushMain(race.host)).rejects.toThrow("[rejected]")
  expect(race.captures.filter(command => command.join(" ") === "git push --quiet origin main")).toHaveLength(5)
})

test("a rebase conflict aborts, leaves local main exactly as it was, and names the conflicting files", async () => {
  const race = await releaseRace()
  race.landsBeforePush.push(pins("0.0.1-alpha.192", "pubkey"))
  expect(await pushMain(race.host)).toEqual({ conflicts: [...PIN_PATHS].sort() })
  expect(await race.head(race.local, "main")).toBe(race.built)
  expect(await git(race.local, ["status", "--porcelain"], race.at)).toBe("")
  expect(await git(race.local, ["rev-parse", "--abbrev-ref", "HEAD"], race.at)).toBe("main")
})

describe("no push ever forces and nothing resets, whatever origin/main does", () => {
  test.each([
    ["origin/main moves once", () => [{ "README.md": "R-1\n" }]],
    ["origin/main moves on every attempt", () => [1, 2, 3, 4, 5].map(n => ({ "README.md": `R-${n}\n` }))],
    ["origin/main changes the pins", () => [pins("0.0.1-alpha.192", "pubkey")]],
  ])("%s", async (_name, lands) => {
    const race = await releaseRace()
    race.landsBeforePush.push(...lands())
    await pushMain(race.host).catch(() => undefined)
    const commands = race.captures.map(command => command.join(" "))
    expect(commands.filter(line => line.startsWith("git push"))).not.toHaveLength(0)
    expect(commands.filter(line => /--force|\s-f\b|\s\+|reset/.test(line))).toEqual([])
  })
})
