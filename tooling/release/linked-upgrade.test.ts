import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises"

import { BuildId } from "../../packages/protocol/src/index"
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake"
import { askedOf, clientConfig, farShell, laidOut, loopbackSsh, pairOf, sshdConfig, standInPipe, USAGE, type Laid, type Loopback } from "./linked-upgrade"

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const sha256 = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

const ARCHIVE = encoded("the mac archive")
const LINUX = encoded("the linux archive")

const manifestOf = (build: string, archives: readonly (readonly [string, Uint8Array])[]): Uint8Array =>
  encoded(JSON.stringify({ build, files: [], archives: archives.map(([system, bytes]) => ({ system, path: `${system}.tar.gz`, bytes: bytes.length, sha256: sha256(bytes) })) }))

const benched = async (build: string) => {
  const bench = fakeWorld(FAKE_START)
  const at = `/builds/${build}`
  const files = {
    folder: async () => {
      await bench.files.writeProgram(`${at}/macos-arm64/tend-daemon`, encoded("daemon"))
      await bench.files.writeAtomic(`${at}/code/roles/builder/index.ts`, encoded("export default 1\n"))
      await bench.files.writeAtomic(`${at}/manifest.json`, manifestOf(build, [["macos-arm64", ARCHIVE], ["linux-x64", LINUX]]))
      await bench.files.writeAtomic(`${at}/macos-arm64.tar.gz`, ARCHIVE)
      await bench.files.writeAtomic(`${at}/linux-x64.tar.gz`, LINUX)
    },
    app: async (archives: readonly (readonly [string, Uint8Array])[]) => {
      const contents = `${at}/Tend.app/Contents`
      await bench.files.writeProgram(`${contents}/MacOS/tend-daemon`, encoded("daemon"))
      await bench.files.writeAtomic(`${contents}/Resources/code/roles/builder/index.ts`, encoded("export default 1\n"))
      await bench.files.writeAtomic(`${contents}/Resources/ships/manifest.json`, manifestOf(build, archives))
      for (const [system, bytes] of archives) await bench.files.writeAtomic(`${contents}/Resources/ships/${system}.tar.gz`, bytes)
    },
  }
  return { bench, at, files }
}

describe("what the linked upgrade gate is asked", () => {
  test("two absolute build folders, old then new, reach the far machine over loopback ssh unless the pipe is named", () => {
    expect(askedOf(["/b/old", "/b/new"])).toEqual({ kind: "asked", old: "/b/old", next: "/b/new", transport: "ssh" })
    expect(askedOf(["--transport", "pipe", "/b/old/", "/b/new"])).toEqual({ kind: "asked", old: "/b/old", next: "/b/new", transport: "pipe" })
  })

  test("a relative folder, one folder, the same folder twice or an unknown transport is refused before anything runs", () => {
    expect(askedOf(["b/old", "/b/new"])).toEqual({ kind: "refused", why: `b/old is not an absolute path; ${USAGE}` })
    expect(askedOf(["/b/old"])).toEqual({ kind: "refused", why: USAGE })
    expect(askedOf(["/b/old", "/b/old/"])).toEqual({ kind: "refused", why: "the old and the new build folder are both /b/old" })
    expect(askedOf(["/b/old", "/b/new", "--transport", "carrier-pigeon"])).toEqual({ kind: "refused", why: `--transport is ssh or pipe, and it was "carrier-pigeon"; ${USAGE}` })
  })
})

describe("where a build folder keeps its daemon, code and ships", () => {
  test("a full build folder is read as one: its own daemon, code and manifest, with this machine's archive checked by sha256", async () => {
    const { bench, at, files } = await benched("0.1.77+abc")
    await files.folder()
    const laid = await laidOut(bench.files, at, "macos-arm64")
    expect(laid).toEqual({
      kind: "laid",
      layout: { from: "build folder", folder: at, daemon: `${at}/macos-arm64/tend-daemon`, code: `${at}/code`, ships: at, build: BuildId.spelled("0.1.77+abc"), archive: { system: "macos-arm64", path: "macos-arm64.tar.gz", bytes: ARCHIVE.length, sha256: sha256(ARCHIVE) } },
    })
  })

  test("a folder holding only the released Tend.app is read from inside the app", async () => {
    const { bench, at, files } = await benched("0.1.78+def")
    await files.app([["macos-arm64", ARCHIVE], ["linux-x64", LINUX]])
    const laid = await laidOut(bench.files, at, "macos-arm64")
    const contents = `${at}/Tend.app/Contents`
    expect(laid.kind === "laid" ? [laid.layout.from, laid.layout.daemon, laid.layout.code, laid.layout.ships] : laid).toEqual(["Tend.app", `${contents}/MacOS/tend-daemon`, `${contents}/Resources/code`, `${contents}/Resources/ships`])
  })

  test("a Tend.app that ships Linux archives only cannot link a Mac, and is refused asking for the full build folder", async () => {
    const { bench, at, files } = await benched("0.1.77+abc")
    await files.app([["linux-x64", LINUX]])
    const laid = await laidOut(bench.files, at, "macos-arm64")
    expect(laid.kind === "refused" ? laid.why : laid).toContain("ships Tend 0.1.77+abc for linux-x64 only, and this machine is macos-arm64: give the full build folder of that tag")
  })

  test("an archive whose bytes are not the ones its manifest lists is refused", async () => {
    const { bench, at, files } = await benched("0.1.77+abc")
    await files.folder()
    await bench.files.writeAtomic(`${at}/macos-arm64.tar.gz`, encoded("tampered"))
    const laid = await laidOut(bench.files, at, "macos-arm64")
    expect(laid.kind === "refused" ? laid.why : laid).toContain(`${at}/macos-arm64.tar.gz has sha256 ${sha256(encoded("tampered"))}, where ${at}/manifest.json lists ${sha256(ARCHIVE)}`)
  })

  test("the old and the new folder must hold two different builds", async () => {
    const { bench, at, files } = await benched("0.1.77+abc")
    await files.folder()
    const laid = await laidOut(bench.files, at, "macos-arm64")
    expect(pairOf(laid, laid)).toEqual({ kind: "refused", why: "the old and the new folder are both Tend 0.1.77+abc: an upgrade needs two builds" })
    const missing: Laid = { kind: "refused", why: "nothing there" }
    expect([pairOf(missing, laid), pairOf(laid, missing)]).toEqual([{ kind: "refused", why: "the old build: nothing there" }, { kind: "refused", why: "the new build: nothing there" }])
  })
})

const LOOP: Loopback = { root: "/tmp/tl-x", alias: "tend-gate-1", port: 40022, user: "someone", farHome: "/tmp/tl-x/far", path: "/usr/bin:/bin" }

describe("the disposable loopback ssh", () => {
  test("sshd listens on loopback alone, takes the one disposable key, forwards nothing, and lands every command in the isolated far home", () => {
    const config = sshdConfig(LOOP).split("\n")
    expect(config).toEqual(expect.arrayContaining(["Port 40022", "ListenAddress 127.0.0.1", "AuthenticationMethods publickey", "AuthorizedKeysFile /tmp/tl-x/ssh/authorized_keys", "AllowUsers someone", "AllowTcpForwarding no", "AllowStreamLocalForwarding no", "PermitUserRC no", "ForceCommand /tmp/tl-x/ssh/far-shell"]))
    expect(farShell(LOOP)).toContain("HOME='/tmp/tl-x/far'\nPATH='/usr/bin:/bin'\nexport HOME PATH")
  })

  test("the client config names the one alias, its key and known host, and trusts nothing else", () => {
    const config = clientConfig(LOOP).split("\n")
    expect(config).toEqual(expect.arrayContaining(["Host tend-gate-1", "  HostName 127.0.0.1", "  Port 40022", "  IdentityFile /tmp/tl-x/ssh/client_ed25519", "  IdentitiesOnly yes", "  IdentityAgent none", "  UserKnownHostsFile /tmp/tl-x/ssh/known_hosts", "  GlobalKnownHostsFile /dev/null", "  StrictHostKeyChecking yes", "  BatchMode yes"]))
  })

  const sshd = Bun.which("sshd", { PATH: `${process.env.PATH ?? ""}:/usr/sbin:/usr/bin` })

  test.if(sshd !== null)("a real sshd on loopback lets the alias in to the far home only, and stops with nothing left", async () => {
    const root = await mkdtemp("/tmp/tl-test-")
    try {
      await mkdir(`${root}/far`)
      const reach = await loopbackSsh(root, `${root}/far`, "/usr/bin:/bin")
      const run = Bun.spawnSync([`${reach.bin}/ssh`, "--", reach.alias, 'printf "%s|%s" "$HOME" "$(pwd -P)"'], { env: { PATH: "/usr/bin:/bin", HOME: `${root}/ssh` } })
      const stranger = Bun.spawnSync([`${reach.bin}/ssh`, "--", "example.invalid", "true"], { env: { PATH: "/usr/bin:/bin", HOME: `${root}/ssh` } })
      await reach.stop()
      const after = Bun.spawnSync([`${reach.bin}/ssh`, "-o", "ConnectTimeout=2", "--", reach.alias, "true"], { env: { PATH: "/usr/bin:/bin", HOME: `${root}/ssh` } })
      expect([run.stdout.toString(), stranger.exitCode === 0, after.exitCode === 0]).toEqual([`${root}/far|${await realpath(`${root}/far`)}`, false, false])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 10_000)

  test("the stand-in pipe runs the alias's commands in the far home and refuses any other host", async () => {
    const root = await mkdtemp("/tmp/tl-test-")
    try {
      await mkdir(`${root}/far`)
      const reach = await standInPipe(root, `${root}/far`, "/usr/bin:/bin")
      const run = Bun.spawnSync([`${reach.bin}/ssh`, "-T", "--", reach.alias, 'printf "%s|%s" "$HOME" "$(pwd -P)"'], { env: { PATH: "/usr/bin:/bin" } })
      const stranger = Bun.spawnSync([`${reach.bin}/ssh`, "--", "example.invalid", "true"], { env: { PATH: "/usr/bin:/bin" } })
      expect([run.stdout.toString(), stranger.exitCode]).toEqual([`${root}/far|${await realpath(`${root}/far`)}`, 255])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
